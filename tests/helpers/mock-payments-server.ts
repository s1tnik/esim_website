// Local bank simulator for the neutral gateway contract. It never contacts payment networks.
import { createServer } from 'node:http';
import { randomUUID } from 'node:crypto';
import type { PaymentIntent, RefundIntent, PaymentState, RefundState } from '../../src/lib/payments/contracts';
const payments = new Map<string, { intent: PaymentIntent; value: PaymentState }>(), paymentKeys = new Map<string, string>();
const refunds = new Map<string, RefundState>(), refundKeys = new Map<string, string>();
const token = process.env.PAYMENT_MOCK_TOKEN ?? 'test_mock_server';
function respond(response: import('node:http').ServerResponse, value: unknown, status = 200) { response.writeHead(status, { 'Content-Type': 'application/json' }); response.end(JSON.stringify(value)); }
createServer(async (request, response) => {
  const url = new URL(request.url ?? '/', 'http://127.0.0.1:3101'), path = url.pathname;
  try {
    if (path === '/health') { respond(response, { ok: true }); return; }
    if (path.startsWith('/mock/checkout/')) {
      const id = decodeURIComponent(path.slice('/mock/checkout/'.length)), row = payments.get(id);
      if (!row) { respond(response, {}, 404); return; }
      if (request.method === 'POST') { row.value.status = 'SUCCEEDED'; row.value.settled = true; row.value.confirmationUrl = null; response.writeHead(303, { Location: row.intent.returnUrl }); response.end(); return; }
      response.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }); response.end('<!doctype html><html lang="ru"><meta charset="utf-8"><title>Локальный симулятор платежа</title><h1>Тестовая оплата — реальные деньги не списываются</h1><form method="POST"><button>Подтвердить тестовую оплату</button></form></html>'); return;
    }
    if (request.headers['x-mock-key'] !== token) { respond(response, {}, 403); return; }
    let raw = ''; for await (const chunk of request) { raw += chunk; if (raw.length > 65536) { respond(response, {}, 413); return; } }
    const body = raw ? JSON.parse(raw) : null, key = String(request.headers['idempotence-key'] ?? '');
    if (path === '/mock/payments' && request.method === 'POST') {
      if (!key || !body?.attemptId || !Number.isInteger(body.amountMinor) || body.amountMinor <= 0) { respond(response, {}, 400); return; }
      const previous = paymentKeys.get(key); if (previous) { respond(response, payments.get(previous)!.value); return; }
      const intent = body as PaymentIntent, back = new URL(intent.returnUrl);
      if (back.origin !== 'http://localhost:3100') { respond(response, {}, 400); return; }
      const id = `pay_${randomUUID().replaceAll('-', '')}`;
      const value: PaymentState = { provider: 'mock', accountId: 'local-simulator', id, orderId: intent.orderId, attemptId: intent.attemptId, amountMinor: intent.amountMinor, currency: intent.currency, testMode: true, status: 'PENDING', settled: false, confirmationUrl: `http://127.0.0.1:3101/mock/checkout/${id}` };
      payments.set(id, { intent, value }); paymentKeys.set(key, id); respond(response, value); return;
    }
    if (path.startsWith('/mock/payments/') && request.method === 'GET') { const row = payments.get(decodeURIComponent(path.slice('/mock/payments/'.length))); respond(response, row?.value ?? {}, row ? 200 : 404); return; }
    if (path === '/mock/refunds' && request.method === 'POST') {
      if (!key) { respond(response, {}, 400); return; }
      const previous = refundKeys.get(key); if (previous) { respond(response, refunds.get(previous)); return; }
      const intent = body as RefundIntent, paid = payments.get(intent.paymentId)?.value;
      if (!paid || paid.status !== 'SUCCEEDED' || !Number.isInteger(intent.amountMinor) || intent.amountMinor <= 0) { respond(response, {}, 400); return; }
      const already = [...refunds.values()].filter(row => row.paymentId === paid.id && row.status !== 'CANCELED').reduce((n, row) => n + row.amountMinor, 0);
      if (already + intent.amountMinor > paid.amountMinor) { respond(response, {}, 409); return; }
      const value: RefundState = { provider: 'mock', accountId: 'local-simulator', id: `ref_${randomUUID().replaceAll('-', '')}`, refundId: intent.refundId, paymentId: intent.paymentId, amountMinor: intent.amountMinor, currency: intent.currency, testMode: true, status: 'SUCCEEDED' };
      refunds.set(value.id, value); refundKeys.set(key, value.id); respond(response, value); return;
    }
    if (path.startsWith('/mock/refunds/by-reference/')) { respond(response, [...refunds.values()].find(row => row.refundId === decodeURIComponent(path.slice('/mock/refunds/by-reference/'.length))) ?? null); return; }
    if (path.startsWith('/mock/refunds/')) { const row = refunds.get(decodeURIComponent(path.slice('/mock/refunds/'.length))); respond(response, row ?? {}, row ? 200 : 404); return; }
    respond(response, {}, 404);
  } catch { respond(response, { error: 'invalid_mock_request' }, 400); }
}).listen(3101, '127.0.0.1');
