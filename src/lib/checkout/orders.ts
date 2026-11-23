import { createHash } from "node:crypto";
import type { PrismaClient } from "@/generated/prisma/client";
import type { BuyerAccess } from "./access";
import { orderAccessWhere } from "./access";
import { normalizeEmail } from "@/lib/auth/crypto";
import { CheckoutError } from "./errors";
export { CheckoutError } from "./errors";
export type CheckoutInput = {
  planId: string;
  priceId: string;
  email: string;
  key: string;
};
export async function createOrder(
  db: PrismaClient,
  access: BuyerAccess,
  input: CheckoutInput,
) {
  if (!access.userId && !access.guestSessionId)
    throw new CheckoutError("unauthorized");
  const email = normalizeEmail(input.email);
  const fingerprint = createHash("sha256")
    .update(JSON.stringify([input.planId, input.priceId, email]))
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
    if (access.userId) {
      const user = await tx.user.findUniqueOrThrow({
        where: { id: access.userId },
        select: { email: true },
      });
      if (user.email !== email) throw new CheckoutError("conflict");
    } else if (
      !(await tx.guestSession.findFirst({
        where: { id: access.guestSessionId, expiresAt: { gt: new Date() } },
        select: { id: true },
      }))
    )
      throw new CheckoutError("unauthorized");
    const plan = await tx.plan.findUnique({
      where: { id: input.planId },
      include: {
        prices: { where: { id: input.priceId, active: true, currency: "RUB" } },
      },
    });
    if (
      !plan ||
      !plan.published ||
      !plan.supplierActive ||
      plan.scheduledActivation
    )
      throw new CheckoutError("not_available");
    const price = plan.prices[0];
    if (!price) throw new CheckoutError("price_changed");
    const row = await tx.order.create({
      data: {
        userId: access.userId,
        buyerEmail: email,
        guestSessionId: access.userId ? undefined : access.guestSessionId,
        checkoutKey: input.key,
        checkoutFingerprint: fingerprint,
        totalMinor: price.amountMinor,
        currency: "RUB",
        items: {
          create: {
            planId: plan.id,
            position: 0,
            planName: plan.name,
            supplierPlanId: plan.supplierPlanId,
            unitPriceMinor: price.amountMinor,
            durationDays: plan.durationDays,
            dataAllowanceMb: plan.dataAllowanceMb,
            isDaily: plan.isDaily,
          },
        },
      },
      select: { id: true },
    });
    return row;
  });
}
