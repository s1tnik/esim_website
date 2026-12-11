import { integer, sum } from './money';
// Refunds use the frozen original allocation, never today's price, tier or coupon rules.
export function refundShares(lines: readonly { position: number; cashMinor: number; spentPoints: number; earnedPoints: number }[], positions: readonly number[], alreadyRefunded: readonly number[]) {
  if (!positions.length || new Set(positions).size !== positions.length || new Set(lines.map(line => line.position)).size !== lines.length) throw new Error('INVALID_REFUND');
  for (const position of positions) if (alreadyRefunded.includes(position) || !lines.some(line => line.position === position)) throw new Error('POSITION_UNAVAILABLE');
  const selected = lines.filter(line => positions.includes(line.position)).sort((a, b) => a.position - b.position);
  for (const line of selected) { integer(line.position); integer(line.cashMinor); integer(line.spentPoints); integer(line.earnedPoints); }
  return { cashMinor: sum(selected.map(line => line.cashMinor)), pointsToRestore: sum(selected.map(line => line.spentPoints)), earnedPointsToCancel: sum(selected.map(line => line.earnedPoints)), positions: selected.map(line => line.position) };
}
