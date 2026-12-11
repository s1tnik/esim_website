import { test } from 'node:test';
import assert from 'node:assert/strict';
import { allocate, ratioFloor, sum } from '../src/lib/pricing/money';
import { loyaltyTier, priceQuote, bonusDates } from '../src/lib/pricing/quote';
test('money allocation conserves every kopeck with deterministic ties and large multiplication', () => {
  assert.deepEqual(allocate(2, [1, 1, 1]), [1, 1, 0]);
  assert.deepEqual(allocate(1, [0, 100, 0]), [0, 1, 0]);
  assert.equal(ratioFloor(Number.MAX_SAFE_INTEGER, 99, 100), 8917127262193581);
  assert.throws(() => allocate(1, [0])); assert.throws(() => allocate(-1, [1]));
  for (let total = 0; total < 211; total++) for (const weights of [[1, 2, 3], [0, 1, 0], [99999, 1, 50]]) assert.equal(sum(allocate(total, weights)), total);
});
test('loyalty thresholds are net cash and the current quote freezes the previous tier', () => {
  assert.equal(loyaltyTier(299899).code, 'TOURIST'); assert.equal(loyaltyTier(299900).code, 'EXPLORER');
  assert.equal(loyaltyTier(995999).code, 'EXPLORER'); assert.equal(loyaltyTier(996000).code, 'NOMAD');
  const quote = priceQuote({ lines: [{ position: 0, grossMinor: 300000 }], lifetimeNetCashMinor: 0, requestedPoints: 0, availablePoints: 0, accountVerified: true });
  assert.equal(quote.tier.cashbackPercent, 5); assert.equal(quote.earnedPoints, 150);
});
test('coupon precedes bonus cap and cashback uses only cash; each position can be refunded independently', () => {
  const quote = priceQuote({ lines: [{ position: 1, grossMinor: 50001 }, { position: 0, grossMinor: 49999 }], lifetimeNetCashMinor: 300000,
    coupon: { type: 'percent', percent: 10, eligiblePositions: [0, 1] }, requestedPoints: 1000, availablePoints: 200, accountVerified: true });
  assert.equal(quote.couponMinor, 10000); assert.equal(quote.spentPoints, 135); assert.equal(quote.cashMinor, 76500); assert.equal(quote.earnedPoints, 53);
  assert.equal(sum(quote.lines.map(line => line.cashMinor + line.couponMinor + line.spentPoints * 100)), quote.grossMinor);
  assert.equal(sum(quote.lines.map(line => line.earnedPoints)), quote.earnedPoints);
  assert.deepEqual(quote.lines.map(line => line.position), [0, 1]);
  const guest = priceQuote({ lines: [{ position: 0, grossMinor: 100000 }], lifetimeNetCashMinor: 0, requestedPoints: 100, availablePoints: 100, accountVerified: false });
  assert.equal(guest.spentPoints, 0); assert.equal(guest.earnedPoints, 50);
});
test('small line prices never become negative and scoped coupons do not discount another item', () => {
  const quote = priceQuote({ lines: [{ position: 0, grossMinor: 51 }, { position: 1, grossMinor: 99949 }], lifetimeNetCashMinor: 996000,
    coupon: { type: 'fixed', amountMinor: 10000, eligiblePositions: [0] }, requestedPoints: 200, availablePoints: 200, accountVerified: true });
  assert.equal(quote.couponMinor, 51); assert.equal(quote.lines[0].cashMinor, 0); assert.ok(quote.lines.every(line => line.cashMinor >= 0));
  assert.equal(sum(quote.lines.map(line => line.spentPoints)), quote.spentPoints);
});
test('pending bonus lasts fifteen days and expiry is a calendar year after availability', () => {
  const dates = bonusDates(new Date('2024-02-14T12:30:00Z'));
  assert.equal(dates.availableAt.toISOString(), '2024-02-29T12:30:00.000Z');
  assert.equal(dates.expiresAt.toISOString(), '2025-02-28T12:30:00.000Z');
});

test('partial refund returns original cash and bonuses without recomputing order-level rounding or tier', async () => {
  const { refundShares } = await import('../src/lib/pricing/refund');
  const quote = priceQuote({ lines: [{ position: 0, grossMinor: 33333 }, { position: 1, grossMinor: 66667 }], lifetimeNetCashMinor: 996000,
    coupon: { type: 'fixed', amountMinor: 10001, eligiblePositions: [0, 1] }, requestedPoints: 99, availablePoints: 99, accountVerified: true });
  const first = refundShares(quote.lines, [0], []), second = refundShares(quote.lines, [1], [0]);
  assert.equal(first.cashMinor + second.cashMinor, quote.cashMinor);
  assert.equal(first.pointsToRestore + second.pointsToRestore, quote.spentPoints);
  assert.equal(first.earnedPointsToCancel + second.earnedPointsToCancel, quote.earnedPoints);
  assert.throws(() => refundShares(quote.lines, [0], [0]));
  assert.throws(() => refundShares(quote.lines, [1, 1], []));
  assert.throws(() => refundShares(quote.lines, [9], []));
});
