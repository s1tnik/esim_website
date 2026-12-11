import { test } from 'node:test';
import assert from 'node:assert/strict';
import { prepareYandexDigitalGoods } from '../src/lib/marketplaces/yandex-digital';
import { YandexOrdersReader, yandexConfig } from '../src/lib/marketplaces/yandex';
const now = new Date('2026-12-09T12:00:00Z');
const item = { id: 12, quantity: 2, codes: ['LPA:1$host$a', 'LPA:1$host$b'], instruction: 'Открыть <настройки>', activateTill: '2027-01-01' };
test('digital codes preserve exact unit count, unique profiles and actual activation deadline', () => {
  assert.deepEqual(prepareYandexDigitalGoods([item], now), { items: [{ id: 12, codes: item.codes, slip: 'Открыть &lt;настройки&gt;', activate_till: '2027-01-01' }] });
  for (const bad of [[{ ...item, quantity: 1 }], [{ ...item, codes: ['same', 'same'] }], [item, item], [{ ...item, activateTill: '2026-02-31' }], [{ ...item, activateTill: '2026-12-08' }], [{ ...item, activateTill: '' }], [{ ...item, id: Number.MAX_SAFE_INTEGER + 1 }]]) assert.throws(() => prepareYandexDigitalGoods(bad, now), /INVALID_DIGITAL_DELIVERY/);
});
test('Market configuration requires explicit read-only mode and does not inherit payment keys', () => {
  assert.throws(() => yandexConfig({}), /not_configured/);
  assert.throws(() => yandexConfig({ YANDEX_MARKET_MODE: 'live', YANDEX_MARKET_API_KEY: 'secret', YANDEX_MARKET_BUSINESS_ID: '1', YANDEX_MARKET_CAMPAIGN_ID: '2' }), /not_configured/);
});
const config = { businessId: 1, campaignId: 2, apiKey: 'secret-only-server' };
const order = { orderId: 45, campaignId: 2, status: 'PROCESSING', programType: 'DBS', fake: true, paymentType: 'PREPAID', items: [{ id: 12, offerId: 'USA-7', count: 2 }], delivery: { type: 'DIGITAL' }, buyer: { email: 'private@example.test' } };
test('new Market reader scopes by campaign/test mode, keeps pagination and strips private fields', async () => {
  let calls = 0;
  const client = new YandexOrdersReader(config, async (url, init) => { calls++; assert.equal(String(url), 'https://api.partner.market.yandex.ru/v1/businesses/1/orders?limit=50&pageToken=next'); assert.equal((init!.headers as Record<string, string>)['Api-Key'], config.apiKey); assert.deepEqual(JSON.parse(init!.body as string), { campaignIds: [2], programTypes: ['DBS'], fake: true }); return Response.json({ orders: [order], paging: { nextPageToken: 'more' } }); });
  const result = await client.page(true, 'next'); assert.equal(calls, 1); assert.equal(result.nextPageToken, 'more'); assert.equal(result.orders[0].processing, true); assert.equal(result.orders[0].digitalDeliverySupported, true); assert.equal('buyer' in result.orders[0], false);
});
test('reader rejects merchant mismatch, wrong test flag and malformed response without retries or leaking API body', async () => {
  for (const value of [{ orders: [{ ...order, campaignId: 3 }] }, { orders: [{ ...order, fake: false }] }, { orders: [{ ...order, programType: 'FBS' }] }, { status: 'ERROR', errors: ['secret'] }]) {
    let calls = 0; const client = new YandexOrdersReader(config, async () => { calls++; return Response.json(value); }); await assert.rejects(client.page(true), /invalid_response/); assert.equal(calls, 1);
  }
  let calls = 0; const client = new YandexOrdersReader(config, async () => { calls++; return new Response('private response', { status: 429 }); }); await assert.rejects(client.page(true), /unavailable/); assert.equal(calls, 1);
});

import { parseMockMarketOrder, requireMarketSimulation } from '../src/lib/marketplaces/simulation';
import { randomUUID } from 'node:crypto';
test('marketplace simulation rejects production/remote hosts and invalid or non-test orders', () => {
  requireMarketSimulation({ MARKETPLACE_MODE: 'mock', APP_URL: 'http://localhost:3000' });
  for (const env of [{ MARKETPLACE_MODE: 'mock', APP_URL: 'http://localhost:3000', NODE_ENV: 'production' }, { MARKETPLACE_MODE: 'mock', APP_URL: 'https://example.com' }, { MARKETPLACE_MODE: 'disabled', APP_URL: 'http://localhost:3000' }]) assert.throws(() => requireMarketSimulation(env), /disabled/);
  const data = { simulationKey: randomUUID(), campaignId: '123', orderId: '456', fake: true, status: 'PROCESSING', paymentType: 'PREPAID', deliveryType: 'EMAIL', currency: 'RUB', processingAt: now.toISOString(), activateTill: '2027-01-01', items: [{ id: '1', offerId: 'USA', quantity: 2, cashMinor: 100001 }] };
  assert.equal(parseMockMarketOrder(data, now).items[0].cashMinor, 100001);
  for (const bad of [{ ...data, fake: false }, { ...data, paymentType: 'POSTPAID' }, { ...data, status: 'UNPAID' }, { ...data, items: [data.items[0], data.items[0]] }, { ...data, items: [{ ...data.items[0], quantity: 3, cashMinor: 2 }] }, { ...data, items: [{ ...data.items[0], quantity: 101 }] }]) assert.throws(() => parseMockMarketOrder(bad, now), /invalid/);
});
