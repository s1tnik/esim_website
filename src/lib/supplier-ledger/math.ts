export type Quality = 'FACT' | 'ESTIMATE' | 'UNKNOWN';
export const MAX_ATOMS = 9223372036854775807n;
export function bounded(value: bigint) { if (value < 0n || value > MAX_ATOMS) throw new Error('INVALID_AMOUNT'); return value; }
export function parseDecimal(value: string, precision: number) {
  const match = /^(0|[1-9]\d*)(?:[.,](\d+))?$/.exec(value.trim());
  if (!match || (match[2]?.length ?? 0) > precision) throw new Error('INVALID_AMOUNT');
  return bounded(BigInt(match[1]) * 10n ** BigInt(precision) + BigInt((match[2] ?? '').padEnd(precision, '0') || '0'));
}
export function decimal(value: bigint | string, precision: number) {
  const amount = BigInt(value), sign = amount < 0n ? '−' : '', abs = amount < 0n ? -amount : amount, divisor = 10n ** BigInt(precision);
  const fraction = String(abs % divisor).padStart(precision, '0').replace(/0+$/, '');
  return `${sign}${abs / divisor}${fraction ? `.${fraction}` : ''}`;
}
export function roundRatio(numerator: bigint, denominator: bigint) { if (numerator < 0n || denominator <= 0n) throw new Error('INVALID_RATIO'); return (numerator * 2n + denominator) / (denominator * 2n); }
export type Balance = { atoms: bigint; rubMinor: bigint | null; quality: Quality };
export function credit(balance: Balance, atoms: bigint, rubMinor: bigint | null, quality: Quality): Balance {
  const total = bounded(balance.atoms + bounded(atoms));
  const unknown = balance.atoms > 0n && balance.rubMinor === null || rubMinor === null;
  return { atoms: total, rubMinor: unknown ? null : bounded((balance.rubMinor ?? 0n) + rubMinor!), quality: unknown ? 'UNKNOWN' : (balance.atoms > 0n && balance.quality === 'ESTIMATE' || quality === 'ESTIMATE') ? 'ESTIMATE' : 'FACT' };
}
export function debit(balance: Balance, atoms: bigint) {
  if (atoms <= 0n || atoms > balance.atoms) throw new Error('INSUFFICIENT_BALANCE');
  const cost = balance.rubMinor === null ? null : atoms === balance.atoms ? balance.rubMinor : roundRatio(balance.rubMinor * atoms, balance.atoms);
  const remaining = balance.atoms - atoms;
  return { cost, valuation: balance.quality, next: { atoms: remaining, rubMinor: remaining === 0n ? 0n : cost === null ? null : balance.rubMinor! - cost, quality: remaining === 0n ? 'FACT' as const : balance.quality } };
}
export function compensation(originalAtoms: bigint, originalRub: bigint | null, previouslyRestoredAtoms: bigint, previouslyRestoredRub: bigint, amount: bigint) {
  if (amount <= 0n || previouslyRestoredAtoms + amount > originalAtoms) throw new Error('COMPENSATION_EXCEEDS_PURCHASE');
  return originalRub === null ? null : roundRatio(originalRub * (previouslyRestoredAtoms + amount), originalAtoms) - previouslyRestoredRub;
}
export function rate(rubMinor: bigint | null, atoms: bigint) { return rubMinor === null || atoms === 0n ? null : decimal(roundRatio(rubMinor * 10000000000n, atoms), 6); }
