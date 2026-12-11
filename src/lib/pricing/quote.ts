import { allocate, integer, ratioFloor, sum } from './money';
export const PRICING_VERSION = 1;
export function loyaltyTier(lifetimeNetCashMinor: number) {
  integer(lifetimeNetCashMinor);
  if (lifetimeNetCashMinor >= 996_000) return { code: 'NOMAD' as const, name: 'Кочевник', cashbackPercent: 10, spendingPercent: 20 };
  if (lifetimeNetCashMinor >= 299_900) return { code: 'EXPLORER' as const, name: 'Исследователь', cashbackPercent: 7, spendingPercent: 15 };
  return { code: 'TOURIST' as const, name: 'Турист', cashbackPercent: 5, spendingPercent: 10 };
}
type Line = { position: number; grossMinor: number };
type Coupon = { type: 'fixed'; amountMinor: number; eligiblePositions: number[] } | { type: 'percent'; percent: number; eligiblePositions: number[] };
export function priceQuote(input: { lines: Line[]; lifetimeNetCashMinor: number; coupon?: Coupon; requestedPoints: number; availablePoints: number; accountVerified: boolean }) {
  if (!input.lines.length || new Set(input.lines.map(line => line.position)).size !== input.lines.length) throw new Error('INVALID_LINES');
  const lines = [...input.lines].sort((a, b) => a.position - b.position);
  for (const line of lines) { integer(line.position); integer(line.grossMinor); if (!line.grossMinor) throw new Error('INVALID_PRICE'); }
  integer(input.requestedPoints); integer(input.availablePoints);
  const grossMinor = sum(lines.map(line => line.grossMinor));
  const tier = loyaltyTier(input.lifetimeNetCashMinor);
  let couponMinor = 0;
  const eligible = lines.map(line => input.coupon?.eligiblePositions.includes(line.position) ? line.grossMinor : 0);
  const eligibleMinor = sum(eligible);
  if (input.coupon) {
    if (input.coupon.type === 'fixed') couponMinor = Math.min(integer(input.coupon.amountMinor), eligibleMinor);
    else { integer(input.coupon.percent); if (input.coupon.percent > 100) throw new Error('INVALID_PERCENT'); couponMinor = ratioFloor(eligibleMinor, input.coupon.percent, 100); }
  }
  const couponShares = allocate(couponMinor, eligible), afterCoupon = lines.map((line, i) => line.grossMinor - couponShares[i]);
  const subtotal = grossMinor - couponMinor;
  const pointsCap = ratioFloor(subtotal, tier.spendingPercent, 10_000);
  const spentPoints = input.accountVerified ? Math.min(input.requestedPoints, input.availablePoints, pointsCap) : 0;
  // One bonus point pays one ruble. Allocate integer points first, then convert to kopecks.
  const pointShares = allocate(spentPoints, afterCoupon);
  // Fractional RUB line prices can make a proportional point share exceed a tiny line's payable amount.
  // Move such points to eligible whole-ruble capacity without changing the order's discount.
  let displaced = 0;
  for (let i = 0; i < pointShares.length; i++) {
    const cap = Math.floor(afterCoupon[i] / 100);
    if (pointShares[i] > cap) { displaced += pointShares[i] - cap; pointShares[i] = cap; }
  }
  for (let i = 0; i < pointShares.length && displaced; i++) {
    const capacity = Math.floor(afterCoupon[i] / 100) - pointShares[i], moved = Math.min(capacity, displaced);
    pointShares[i] += moved; displaced -= moved;
  }
  // If all positions are sub-ruble, no whole point can be assigned to any position.
  const actualSpentPoints = spentPoints - displaced;
  const cash = afterCoupon.map((value, i) => value - pointShares[i] * 100), cashMinor = sum(cash);
  const earnedPoints = ratioFloor(cashMinor, tier.cashbackPercent, 10_000);
  const earnedShares = allocate(earnedPoints, cash);
  return { version: PRICING_VERSION, tier, grossMinor, couponMinor, spentPoints: actualSpentPoints, bonusMinor: actualSpentPoints * 100, cashMinor, earnedPoints,
    lines: lines.map((line, i) => ({ ...line, couponMinor: couponShares[i], spentPoints: pointShares[i], cashMinor: cash[i], earnedPoints: earnedShares[i] })) };
}
export function bonusDates(paidAt: Date) {
  if (!Number.isFinite(paidAt.getTime())) throw new Error('INVALID_DATE');
  const availableAt = new Date(paidAt.getTime() + 15 * 24 * 60 * 60_000);
  // Calendar year from availability. Feb 29 expires on Feb 28 the following non-leap year.
  const expiresAt = new Date(availableAt), month = expiresAt.getUTCMonth();
  expiresAt.setUTCFullYear(expiresAt.getUTCFullYear() + 1);
  if (expiresAt.getUTCMonth() !== month) expiresAt.setUTCDate(0);
  return { availableAt, expiresAt };
}
