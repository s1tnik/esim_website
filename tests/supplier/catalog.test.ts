import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseTsimCatalogPage } from '../../src/lib/supplier/catalog';
import { tsimProductionConfig } from '../../src/lib/supplier/config';
import { TsimProductionSupplier, fulfillmentSupplier } from '../../src/lib/fulfillment/tsim-adapter';
import { CredentialVault } from '../../src/lib/fulfillment/credentials';

const plan = { channel_dataplan_id: 'a'.repeat(32), channel_dataplan_name: 'Daily test', price: '1.390', currency: 'USD', status: '1', day: 1, data_allowance: '500', day_data_allowance: '500', is_daily: true, can_query: 1, topup_support: 1, scheduled_activation: 0, time_zone: 'UTC +8:00', coverages: [{ country_code: 'AF', telecom_operator: [] }] };
const page = { total: 14110, per_page: '100', current_page: 1, last_page: 142, data: [plan] };
test('real catalog shape keeps fractional supplier cost and daily semantics without inventing retail prices', () => {
  const parsed = parseTsimCatalogPage(page);
  assert.equal(parsed.data[0].price, '1.390');
  assert.equal(parsed.per_page, 100);
  assert.equal(parsed.data[0].scheduled_activation, false);
  assert.equal(parsed.data[0].is_daily, true);
  assert.equal(parsed.data[0].day_data_allowance, '500');
  for (const bad of [ { ...plan, price: '-1' }, { ...plan, price: 1.39 }, { ...plan, currency: 'usd' }, { ...plan, status: 'unknown' } ]) {
    assert.throws(() => parseTsimCatalogPage({ ...page, data: [bad] }));
  }
  assert.throws(() => parseTsimCatalogPage({ ...page, data: [plan, plan] }));
  assert.throws(() => parseTsimCatalogPage({ ...page, last_page: 1 }));
});
test('production config requires the production host and separate purchase confirmation', () => {
  const env = { TSIM_BASE_URL: 'https://api.tsimtech.com', TSIM_ACCOUNT: 'a', TSIM_SECRET: 's' };
  assert.equal(tsimProductionConfig(env).allowPurchases, false);
  assert.throws(() => tsimProductionConfig({ ...env, TSIM_BASE_URL: 'https://api.tsimtech.top' }));
  assert.throws(() => tsimProductionConfig({ ...env, TSIM_ALLOW_PURCHASES: 'true' }));
  assert.equal(tsimProductionConfig({ ...env, TSIM_ALLOW_PURCHASES: 'true', TSIM_PRODUCTION_PURCHASES_CONFIRMED: 'true' }).allowPurchases, true);
});
test('production profile is read-only by default, preserves environment in encryption, rejects a different plan', async t => {
  const previous = { ...process.env };
  t.after(() => { for (const key of Object.keys(process.env)) if (!(key in previous)) delete process.env[key]; Object.assign(process.env, previous); });
  Object.assign(process.env, { TSIM_BASE_URL: 'https://api.tsimtech.com', TSIM_ACCOUNT: 'a', TSIM_SECRET: 's', TSIM_ALLOW_PURCHASES: 'false' });
  let calls = 0;
  t.mock.method(globalThis, 'fetch', async (url: URL, init: RequestInit) => {
    calls++;
    assert.equal(url.origin, 'https://api.tsimtech.com');
    assert.equal(url.pathname, '/tsim/v1/topupDetail');
    assert.deepEqual(JSON.parse(init.body as string), { topup_id: 'order-1' });
    return Response.json({ code: 1, msg: 'Success', result: { topup_id: 'order-1', channel_dataplan_id: plan.channel_dataplan_id, success_number: 1, device_ids: ['device-1'], lpa_str: ['LPA:1$example.test$private-test-code'], ios_esim_install_link: ['https://esimsetup.apple.com/esim_qrcode_provisioning?carddata=test'], android_esim_install_link: ['https://evil.invalid/install'] } });
  });
  const supplier = new TsimProductionSupplier();
  await assert.rejects(supplier.subscribe('item', plan.channel_dataplan_id));
  assert.equal(calls, 0);
  const profile = await supplier.profile('order-1', plan.channel_dataplan_id);
  assert.equal(profile?.credentials.mode, 'tsim-production');
  assert.equal(profile?.credentials.androidInstallUrl, null);
  const vault = new CredentialVault({ v1: Buffer.alloc(32, 1) }, 'v1');
  const encrypted = vault.encrypt(profile!.credentials, 'production-test');
  assert.equal(vault.decrypt(encrypted.bytes, 'v1', 'production-test').mode, 'tsim-production');
  await assert.rejects(supplier.profile('order-1', 'b'.repeat(32)), /WRONG_SUPPLIER_PLAN/);
  process.env.SUPPLIER_MODE = 'tsim-production';
  assert.throws(() => fulfillmentSupplier(), /PRODUCTION_PAYMENT_PIPELINE_NOT_READY/);
});
test('production procurement rechecks the plan and never subscribes a scheduled, unavailable or mismatched SKU', async t => {
  const previous = { ...process.env };
  t.after(() => { for (const key of Object.keys(process.env)) if (!(key in previous)) delete process.env[key]; Object.assign(process.env, previous); });
  Object.assign(process.env, { TSIM_BASE_URL: 'https://api.tsimtech.com', TSIM_ACCOUNT: 'a', TSIM_SECRET: 's', TSIM_ALLOW_PURCHASES: 'true', TSIM_PRODUCTION_PURCHASES_CONFIRMED: 'true' });
  let responsePlan = { ...plan }, purchases = 0;
  t.mock.method(globalThis, 'fetch', async (url: URL, init: RequestInit) => {
    if (url.pathname === '/tsim/v2/dataplanInfo') return Response.json({ code: 1, msg: 'Success', result: responsePlan });
    assert.equal(url.pathname, '/tsim/v1/esimSubscribe');
    const request = JSON.parse(init.body as string);
    assert.deepEqual(request, { number: 1, channel_dataplan_id: plan.channel_dataplan_id, custom_order_no: 'item-1' });
    purchases++;
    throw new Error('Uncertain transport');
  });
  const supplier = new TsimProductionSupplier();
  for (const bad of [{ ...plan, scheduled_activation: 1 }, { ...plan, status: '0' }, { ...plan, channel_dataplan_id: 'b'.repeat(32) }]) {
    responsePlan = bad;
    await assert.rejects(supplier.subscribe('item-1', plan.channel_dataplan_id));
  }
  assert.equal(purchases, 0);
  responsePlan = plan;
  await assert.rejects(supplier.subscribe('item-1', plan.channel_dataplan_id));
  assert.equal(purchases, 1);
});
test('test-payment fulfillment refuses a production supplier before claiming a job', async () => {
  const { processFulfillment } = await import('../../src/lib/fulfillment/service');
  const supplier = { purchaseEnvironment: 'production' as const, supplier: 'tsim', accountId: 'production', async subscribe() { throw new Error('must not purchase'); }, async reconcile() { return null; }, async profile() { return null; } };
  const db = {} as Parameters<typeof processFulfillment>[0];
  await assert.rejects(processFulfillment(db, supplier, new CredentialVault({ v1: Buffer.alloc(32, 1) }, 'v1')), /PRODUCTION_PAYMENT_PIPELINE_NOT_READY/);
});
test('catalogue retries are bounded and apply only to read transport failures, never to authentication rejection or purchase',async t=>{
 const {readSupplierPage}=await import('../../src/lib/supplier/sync');const {TsimClient}=await import('../../src/lib/supplier/tsim');let calls=0;
 t.mock.method(globalThis,'fetch',async()=>{calls++;return calls===1?new Response('upstream unavailable',{status:503}):Response.json({code:1,msg:'Success',result:{test:true}});});
 const client=new TsimClient({account:'test',secret:'test',baseUrl:'https://api.tsimtech.com',allowPurchases:false});assert.deepEqual(await readSupplierPage(client,1,100),{test:true});assert.equal(calls,2);
 t.mock.method(globalThis,'fetch',async()=>{calls++;return Response.json({code:2000,msg:'private detail',result:null});});const before=calls;await assert.rejects(readSupplierPage(client,1,100));assert.equal(calls-before,1);
});
