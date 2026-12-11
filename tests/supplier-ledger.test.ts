import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseDecimal, decimal, credit, debit, compensation, rate } from '../src/lib/supplier-ledger/math';
test('supplier amounts use exact millionths and kopecks, never binary floating point', () => {
  assert.equal(parseDecimal('1,23', 2), 123n); assert.equal(parseDecimal('0.000001', 6), 1n); assert.equal(decimal(1234567890123456789n, 6), '1234567890123.456789');
  for (const value of ['1e2', '-1', 'NaN', '01', '1.0000001', '99999999999999999999999999']) assert.throws(() => parseDecimal(value, 6));
  assert.throws(() => parseDecimal('1.234', 2));
});
test('weighted balance changes on topup, while prior purchase and partial compensation keep their original cost', () => {
  let balance = credit({ atoms: 0n, rubMinor: 0n, quality: 'FACT' }, 100000000n, 900000n, 'FACT');
  balance = credit(balance, 100000000n, 1100000n, 'FACT'); assert.equal(rate(balance.rubMinor, balance.atoms), '100');
  const purchase = debit(balance, 10000000n); assert.equal(purchase.cost, 100000n);
  balance = credit(purchase.next, 100000000n, 1400000n, 'FACT'); assert.notEqual(rate(balance.rubMinor, balance.atoms), '100');
  assert.equal(compensation(10000000n, purchase.cost, 0n, 0n, 7000000n), 70000n); assert.equal(purchase.cost, 100000n);
});
test('cumulative partial compensation and sequential debits conserve every kopeck', () => {
  const first = compensation(3n, 2n, 0n, 0n, 1n)!; const second = compensation(3n, 2n, 1n, first, 1n)!; const third = compensation(3n, 2n, 2n, first + second, 1n)!; assert.deepEqual([first, second, third], [1n, 0n, 1n]);
  assert.throws(() => compensation(3n, 2n, 2n, 1n, 2n));
  let balance = { atoms: 3n, rubMinor: 11n as bigint | null, quality: 'FACT' as const }; let total = 0n;
  for (let i = 0; i < 3; i++) { const result = debit(balance, 1n); total += result.cost!; balance = result.next as typeof balance; } assert.equal(total, 11n); assert.equal(balance.rubMinor, 0n);
});
test('unknown and estimated costs remain explicit and become a known empty balance only after full depletion', () => {
  let balance = credit({ atoms: 0n, rubMinor: 0n, quality: 'FACT' }, 50n, null, 'UNKNOWN');
  balance = credit(balance, 10n, 9000n, 'FACT'); assert.equal(balance.rubMinor, null); assert.equal(debit(balance, 1n).cost, null);
  assert.deepEqual(debit(balance, 60n).next, { atoms: 0n, rubMinor: 0n, quality: 'FACT' }); assert.equal(compensation(50n, null, 0n, 0n, 7n), null);
  assert.equal(credit({ atoms: 1n, rubMinor: 1n, quality: 'ESTIMATE' }, 1n, 1n, 'FACT').quality, 'ESTIMATE');
});
