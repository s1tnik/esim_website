import { test } from 'node:test';
import assert from 'node:assert/strict';
import { TsimClient, TsimError } from '../../src/lib/supplier/tsim';
import { tsimConfig } from '../../src/lib/supplier/config';
import { signTsim } from '../../src/lib/supplier/signature';

test('configuration requires credentials and a clean HTTPS API origin', () => {
  assert.throws(() => tsimConfig({}));
  for (const base of ['http://example.com', 'https://user:pass@example.com', 'https://example.com/api', 'https://example.com?secret=x']) {
    assert.throws(() => tsimConfig({ TSIM_ACCOUNT: 'a', TSIM_SECRET: 's', TSIM_BASE_URL: base }));
  }
  assert.equal(tsimConfig({ TSIM_ACCOUNT: 'a', TSIM_SECRET: 's' }).allowPurchases, false);
});

test('catalog request is signed and application errors are rejected', async (t) => {
  let calls = 0;
  t.mock.method(globalThis, 'fetch', async (url: URL, init: RequestInit) => {
    calls++;
    assert.equal(url.pathname, '/tsim/v2/dataplanList');
    assert.equal(url.searchParams.get('type'), 'esim');
    assert.equal(init.method, 'GET');
    const headers = init.headers as Record<string, string>;
    assert.equal(headers['TSIM-SIGN'], signTsim('a', 's', headers['TSIM-NONCE'], headers['TSIM-TIMESTAMP']));
    return Response.json({ code: 0, msg: 'private supplier message', result: null });
  });
  await assert.rejects(new TsimClient({ account: 'a', secret: 's' }).listPlans(), (error: unknown) => error instanceof TsimError && error.kind === 'rejected' && !error.message.includes('private'));
  assert.equal(calls, 1);
});

test('purchases are disabled by default; uncertain purchases are never retried', async (t) => {
  let calls = 0;
  t.mock.method(globalThis, 'fetch', async () => { calls++; throw new Error('timeout'); });
  const input = { planId: 'sandbox-plan', orderId: 'order-1' };
  await assert.rejects(new TsimClient({ account: 'a', secret: 's' }).subscribe(input));
  assert.equal(calls, 0);
  await assert.rejects(new TsimClient({ account: 'a', secret: 's', allowPurchases: true }).subscribe(input), (error: unknown) => error instanceof TsimError && error.kind === 'transport');
  assert.equal(calls, 1);
});
