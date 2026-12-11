import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { parsePayment, parseRefund, parseMinor } from '../src/lib/payments/contracts';
import { mockConfig } from '../src/lib/payments/gateways/mock';
test('neutral payment references need not be UUIDs, while money and merchant bindings remain strict', () => {
  const value = { provider: 'mock', accountId: 'merchant-1', id: 'opaque_payment-001', orderId: randomUUID(), attemptId: randomUUID(), amountMinor: 59123, currency: 'RUB', testMode: true, status: 'SUCCEEDED', settled: true, confirmationUrl: null };
  assert.equal(parsePayment(value).id, 'opaque_payment-001');
  for (const patch of [{ amountMinor: 0 }, { amountMinor: 1.2 }, { amountMinor: Number.MAX_SAFE_INTEGER }, { id: 'bad\nref' }, { testMode: 'true' }, { status: 'APPROVED' }, { provider: '' }]) assert.throws(() => parsePayment({ ...value, ...patch }));
  assert.equal(parseMinor('591.23'), 59123); assert.throws(() => parseMinor('1e3')); assert.throws(() => parseMinor('0.00'));
  assert.equal(parseRefund({ provider: 'mock', accountId: 'merchant-1', id: 'refund-abc', paymentId: value.id, refundId: randomUUID(), amountMinor: 123, currency: 'RUB', status: 'PENDING', testMode: true }).amountMinor, 123);
});
test('mock payment gateway is restricted to explicit development loopback settings', () => {
  const env = { PAYMENT_PROVIDER: 'mock', PAYMENTS_MODE: 'test', PAYMENT_MOCK_URL: 'http://127.0.0.1:3101/mock/', PAYMENT_MOCK_TOKEN: 'test_local', APP_URL: 'http://localhost:3000' };
  assert.equal(mockConfig(env).accountId, 'local-simulator');
  for (const patch of [{ NODE_ENV: 'production' }, { PAYMENT_PROVIDER: 'ozon' }, { PAYMENTS_MODE: 'live' }, { PAYMENT_MOCK_URL: 'http://external.example/mock/' }, { APP_URL: 'https://store.example' }, { PAYMENT_MOCK_TOKEN: '' }, { PAYMENT_MOCK_URL: 'http://user:pass@127.0.0.1/mock/' }]) assert.throws(() => mockConfig({ ...env, ...patch }));
});
