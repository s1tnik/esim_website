import {CONSENT_VERSION} from "@/lib/auth/consent";
import { checkoutPricing, couponCode, type PricingInput } from "./pricing";
import { reservePoints } from "@/lib/loyalty/ledger";
import { publicTariffDetails } from "@/lib/catalog/details";
import { createHash } from "node:crypto";
import type { PrismaClient } from "@/generated/prisma/client";
import type { BuyerAccess } from "./access";
import { orderAccessWhere } from "./access";
import { normalizeEmail } from "@/lib/auth/crypto";
import { CheckoutError } from "./errors";
export { CheckoutError } from "./errors";
export type CheckoutInput = PricingInput & { key: string;paymentMethod?:'card'|'sbp';marketing?:boolean };
export async function createOrder(
  db: PrismaClient,
  access: BuyerAccess,
  input: CheckoutInput,
) {
  if (!access.userId && !access.guestSessionId)
    throw new CheckoutError("unauthorized");
  const email = normalizeEmail(input.email);
  const fingerprint = createHash("sha256")
    .update(JSON.stringify([input.planId, input.priceId, email, input.bonusPoints ?? 0, couponCode(input.couponCode), input.expectedTotalMinor ?? null, input.paymentMethod??null, input.marketing??false]))
    .digest("hex");
  return db.$transaction(async (tx) => {
    // Shared per-checkout key lock: double clicks cannot create multiple orders.
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${input.key}, 0))`;
    const previous = await tx.order.findUnique({
      where: { checkoutKey: input.key },
      select: { id: true, checkoutFingerprint: true },
    });
    if (previous) {
      const owned = await tx.order.findFirst({
        where: { id: previous.id, ...orderAccessWhere(access) },
        select: { id: true },
      });
      if (!owned || previous.checkoutFingerprint !== fingerprint)
        throw new CheckoutError("conflict");
      return { id: previous.id };
    }
    // Lock the buyer to serialize order limits; never trust a submitted userId.
    const scope = access.userId ?? access.guestSessionId!;
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`checkout:${scope}`}, 0))`;
    if (
      (await tx.order.count({
        where: {
          ...orderAccessWhere(access),
          createdAt: { gt: new Date(Date.now() - 10 * 60_000) },
        },
      })) >= 10
    )
      throw new CheckoutError("rate_limit");
    const { plan, price, quote, coupon, buyerHash } = await checkoutPricing(tx, access, input);
    const share = quote.lines[0];
    const row = await tx.order.create({
      data: {
        userId: access.userId,
        buyerEmail: email,
        buyerEmailVerifiedAt: new Date(),
        guestSessionId: access.userId ? undefined : access.guestSessionId,
        checkoutKey: input.key,
        checkoutFingerprint: fingerprint,
        totalMinor: quote.cashMinor,
        pricingSnapshot: { ...quote, couponCode: coupon?.code ?? null, paymentMethod:input.paymentMethod??null,marketingConsent:{enabled:input.marketing??false,version:CONSENT_VERSION,recordedAt:new Date().toISOString()} },
        currency: "RUB",
        items: {
          create: {
            planId: plan.id,
            position: 0,
            planName: plan.name,
            tariffSnapshot: {
              version: 1,
              name: plan.name,
              ...publicTariffDetails(plan),
              durationDays: plan.durationDays,
              dataAllowanceMb: plan.dataAllowanceMb?.toString() ?? null,
              isDaily: plan.isDaily,
              supplierTimeZone: plan.supplierTimeZone,
              priceMinor: price.amountMinor,
              currency: "RUB",
              coverages: plan.coverages.map(c => ({ code: c.countryCode, name: c.country.nameRu, operators: c.operators })),
            },
            supplierPlanId: plan.supplierPlanId,
            supplier: plan.supplier,
            unitPriceMinor: price.amountMinor,
            cashPaidMinor: share.cashMinor,
            couponDiscountMinor: share.couponMinor,
            bonusSpentPoints: share.spentPoints,
            bonusEarnedPoints: share.earnedPoints,
            durationDays: plan.durationDays,
            dataAllowanceMb: plan.dataAllowanceMb,
            isDaily: plan.isDaily,
          },
        },
      },
      select: { id: true },
    });
    const item = await tx.orderItem.findFirstOrThrow({ where: { orderId: row.id } });
    if (access.userId) await reservePoints(tx, access.userId, item.id, share.spentPoints);
    if (coupon) await tx.couponUse.create({ data: { couponId: coupon.id, orderId: row.id, buyerHash } });
    return row;
  });
}
