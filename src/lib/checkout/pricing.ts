import { createHash } from 'node:crypto';
import type { Prisma } from '@/generated/prisma/client';
import type { BuyerAccess } from './access';
import { CheckoutError } from './errors';
import { normalizeEmail } from '@/lib/auth/crypto';
import { EMAIL_PROOF_TTL } from '@/lib/auth/codes';
import { loyaltyStateTx } from '@/lib/loyalty/ledger';
import { priceQuote } from '@/lib/pricing/quote';
export type PricingInput = { planId: string; priceId: string; email: string; bonusPoints?: number; couponCode?: string; expectedTotalMinor?: number };
export const couponCode = (value?: string) => (value ?? '').trim().toUpperCase();
export async function checkoutPricing(tx: Prisma.TransactionClient, access: BuyerAccess, input: PricingInput) {
  const email = normalizeEmail(input.email), points = input.bonusPoints ?? 0, code = couponCode(input.couponCode);
  if (!Number.isSafeInteger(points) || points < 0 || points > 20_000_000 || (code && !/^[A-Z0-9_-]{1,64}$/.test(code))) throw new CheckoutError('promotion_invalid');
  if (access.userId) {
    const user = await tx.user.findUniqueOrThrow({ where: { id: access.userId }, select: { email: true } });
    if (user.email !== email) throw new CheckoutError('conflict');
  } else {
    const guest = access.guestSessionId ? await tx.guestSession.findFirst({ where: { id: access.guestSessionId, expiresAt: { gt: new Date() } } }) : null;
    if (!guest) throw new CheckoutError('unauthorized');
    if (guest.verifiedEmail !== email || !guest.emailVerifiedAt || guest.emailVerifiedAt.getTime() < Date.now() - EMAIL_PROOF_TTL) throw new CheckoutError('email_unverified');
    if (points) throw new CheckoutError('unauthorized');
  }
  const ownerId = access.userId ?? (await tx.user.findUnique({ where: { email }, select: { id: true } }))?.id;
  const state = ownerId ? await loyaltyStateTx(tx, ownerId) : { lifetimeNetCashMinor: 0, availablePoints: 0 };
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`promotion:${email}`}, 0))`;
  const plan = await tx.plan.findUnique({ where: { id: input.planId }, include: { coverages: { include: { country: true } }, prices: { where: { id: input.priceId, active: true, currency: 'RUB' } } } });
  if (!plan || !plan.published || !plan.supplierActive || plan.scheduledActivation) throw new CheckoutError('not_available');
  const price = plan.prices[0]; if (!price) throw new CheckoutError('price_changed');
  const buyerHash = createHash('sha256').update(email).digest('hex');
  const identity: Prisma.CouponUseWhereInput = { OR: [{ buyerHash }, ...(ownerId ? [{ order: { userId: ownerId } }] : [])] };
  let coupon = null;
  if (code) {
    await tx.$queryRaw`SELECT id FROM "Coupon" WHERE code = ${code} FOR UPDATE`;
    coupon = await tx.coupon.findUnique({ where: { code } });
    const now = new Date();
    if (!coupon || !coupon.enabled || coupon.startsAt > now || coupon.endsAt <= now || price.amountMinor < coupon.minSubtotalMinor || (coupon.planIds.length && !coupon.planIds.includes(plan.id))) throw new CheckoutError('promotion_invalid');
    const active: Prisma.CouponUseWhereInput = { couponId: coupon.id, status: { not: 'RELEASED' } };
    if ((coupon.maxUses !== null && await tx.couponUse.count({ where: active }) >= coupon.maxUses) || await tx.couponUse.count({ where: { ...active, ...identity } }) >= coupon.perBuyerLimit) throw new CheckoutError('promotion_invalid');
    if (coupon.firstPurchase) {
      if (await tx.order.count({ where: { channel: 'WEBSITE', paidAt: { not: null }, OR: [{ buyerEmail: email }, ...(ownerId ? [{ userId: ownerId }] : [])] } }) ||
          await tx.couponUse.count({ where: { ...identity, status: { not: 'RELEASED' }, coupon: { firstPurchase: true } } })) throw new CheckoutError('promotion_invalid');
    }
  }
  const quote = priceQuote({ lines: [{ position: 0, grossMinor: price.amountMinor }], lifetimeNetCashMinor: state.lifetimeNetCashMinor,
    requestedPoints: points, availablePoints: state.availablePoints, accountVerified: Boolean(access.userId),
    ...(coupon ? { coupon: coupon.type === 'PERCENT' ? { type: 'percent' as const, percent: coupon.value, eligiblePositions: [0] } : { type: 'fixed' as const, amountMinor: coupon.value, eligiblePositions: [0] } } : {}) });
  if (quote.cashMinor <= 0) throw new CheckoutError('promotion_invalid');
  if (input.expectedTotalMinor !== undefined && input.expectedTotalMinor !== quote.cashMinor) throw new CheckoutError('price_changed');
  return { plan, price, quote, coupon, buyerHash };
}
