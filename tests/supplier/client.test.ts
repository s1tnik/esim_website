import { test } from 'node:test';
import assert from 'node:assert/strict';
import { TsimClient, TsimError } from '../../src/lib/supplier/tsim';
import { tsimConfig, tsimSandboxConfig, tsimCatalogConfig, TSIM_SANDBOX_URL } from '../../src/lib/supplier/config';
import { signTsim } from '../../src/lib/supplier/signature';

test('configuration requires credentials and a clean HTTPS API origin', () => {
  assert.throws(() => tsimConfig({}));
  for (const base of ['http://example.com', 'https://user:pass@example.com', 'https://example.com/api', 'https://example.com?secret=x']) {
    assert.throws(() => tsimConfig({ TSIM_ACCOUNT: 'a', TSIM_SECRET: 's', TSIM_BASE_URL: base }));
  }
  assert.equal(tsimConfig({ TSIM_ACCOUNT: 'a', TSIM_SECRET: 's' }).allowPurchases, false);
  assert.equal(tsimConfig({ TSIM_ACCOUNT: 'a', TSIM_SECRET: 's' }).baseUrl, TSIM_SANDBOX_URL);
});

test('sandbox procurement rejects the production host even with both purchase flags', () => {
  const env = { TSIM_ACCOUNT: 'a', TSIM_SECRET: 's', TSIM_ALLOW_PURCHASES: 'true', TSIM_SANDBOX_CONFIRMED: 'true' };
  assert.equal(tsimSandboxConfig(env).baseUrl, TSIM_SANDBOX_URL);
  assert.throws(() => tsimSandboxConfig({ ...env, TSIM_BASE_URL: 'https://api.tsimtech.com' }), /SANDBOX_HOST_REQUIRED/);
  assert.throws(() => tsimSandboxConfig({ ...env, TSIM_BASE_URL: 'https://other.invalid' }), /SANDBOX_HOST_REQUIRED/);
  assert.throws(() => tsimSandboxConfig({ ...env, TSIM_ALLOW_PURCHASES: 'false' }), /SANDBOX_NOT_CONFIRMED/);
  assert.throws(() => tsimSandboxConfig({ ...env, TSIM_SANDBOX_CONFIRMED: 'false' }), /SANDBOX_NOT_CONFIRMED/);
});

test('catalog request is signed and application errors are rejected', async (t) => {
  let calls = 0;
  t.mock.method(globalThis, 'fetch', async (url: URL, init: RequestInit) => {
    calls++;
    assert.equal(url.origin, TSIM_SANDBOX_URL);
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

test('HTTP failures preserve only a status for diagnostics and never retry or expose HTML', async (t) => {
  let calls = 0;
  t.mock.method(globalThis, 'fetch', async () => {
    calls++;
    return new Response('<html>private supplier diagnostic</html>', { status: 500 });
  });
  await assert.rejects(new TsimClient({ account: 'a', secret: 's' }).listPlans(), (error: unknown) =>
    error instanceof TsimError && error.httpStatus === 500 && error.kind === 'transport' && !error.message.includes('private'));
  assert.equal(calls, 1);
});

test('separate production catalog credentials never inherit sandbox purchase permission', async (t) => {
  const config = tsimCatalogConfig({ TSIM_CATALOG_ACCOUNT: 'catalog-a', TSIM_CATALOG_SECRET: 'catalog-s', TSIM_ACCOUNT: 'order-a', TSIM_SECRET: 'order-s', TSIM_ALLOW_PURCHASES: 'true' });
  assert.equal(config.account, 'catalog-a'); assert.equal(config.baseUrl, 'https://api.tsimtech.com'); assert.equal(config.allowPurchases, false);
  let calls = 0; t.mock.method(globalThis, 'fetch', async () => { calls++; return Response.json({ code: 1, msg: 'Success', result: {} }); });
  await assert.rejects(new TsimClient(config).subscribe({ planId: 'any', orderId: 'any' })); assert.equal(calls, 0);
});


test('catalogue permits slow read responses without extending procurement timeouts', async (t) => {
  const timeouts: number[]=[];
  t.mock.method(AbortSignal, 'timeout', (ms: number) => {timeouts.push(ms);return new AbortController().signal;});
  t.mock.method(globalThis, 'fetch', async () => Response.json({code:1,msg:'Success',result:{topup_id:'test-order'}}));
  const client=new TsimClient({account:'a',secret:'s',allowPurchases:true});
  await client.listPlans();
  await client.subscribe({planId:'test-plan',orderId:'local-only'});
  assert.deepEqual(timeouts,[30000,15000]);
});
