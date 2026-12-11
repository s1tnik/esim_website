// Amounts are integer minor units. Multiplication and ratios never use binary floating-point.
export function integer(value: number, label = 'amount') {
  if (!Number.isSafeInteger(value) || value < 0) throw new Error(`INVALID_${label.toUpperCase()}`);
  return value;
}
export function sum(values: readonly number[]) {
  return values.reduce((total, value) => integer(total + integer(value)), 0);
}
export function ratioFloor(amount: number, numerator: number, denominator: number) {
  integer(amount); integer(numerator); integer(denominator);
  if (!denominator) throw new Error('INVALID_DENOMINATOR');
  const result = BigInt(amount) * BigInt(numerator) / BigInt(denominator);
  if (result > BigInt(Number.MAX_SAFE_INTEGER)) throw new Error('AMOUNT_OVERFLOW');
  return Number(result);
}
// Largest remainder, with deterministic tie-breaking by input position.
export function allocate(amount: number, weights: readonly number[]) {
  integer(amount); weights.forEach(value => integer(value));
  const total = weights.reduce((n, value) => n + BigInt(value), 0n);
  if (!total) { if (amount) throw new Error('NO_ALLOCATION_BASE'); return weights.map(() => 0); }
  const parts = weights.map((weight, index) => ({ index, value: BigInt(amount) * BigInt(weight) / total, remainder: BigInt(amount) * BigInt(weight) % total }));
  let remainder = BigInt(amount) - parts.reduce((n, p) => n + p.value, 0n);
  for (const part of [...parts].sort((a, b) => a.remainder === b.remainder ? a.index - b.index : a.remainder > b.remainder ? -1 : 1)) {
    if (!remainder) break;
    if (part.remainder) { part.value++; remainder--; }
  }
  if (remainder) throw new Error('ALLOCATION_FAILED');
  return parts.map(part => Number(part.value));
}
