// A local simulator contract, not an Ozon API implementation.
import type { Prisma } from '@/generated/prisma/client';
import { PaymentError } from '../config';
import { parsePayment, parseRefund, type Gateway, type PaymentIntent, type RefundIntent } from '../contracts';
export type MockConfig = { baseUrl: string; token: string; accountId: string; appOrigin: string };
export function mockConfig(env: Record<string, string | undefined> = process.env): MockConfig {
  try {
    if (env.NODE_ENV === 'production' || env.PAYMENTS_MODE !== 'test' || env.PAYMENT_PROVIDER !== 'mock' || !env.PAYMENT_MOCK_TOKEN?.startsWith('test_')) throw new Error();
    const base = new URL(env.PAYMENT_MOCK_URL ?? ''), app = new URL(env.APP_URL ?? '');
    for (const url of [base, app]) if (!['localhost', '127.0.0.1', '[::1]'].includes(url.hostname) || url.protocol !== 'http:' || url.username || url.password || url.search || url.hash) throw new Error();
    if (base.pathname !== '/mock/' || app.pathname !== '/') throw new Error();
    return { baseUrl: base.href, token: env.PAYMENT_MOCK_TOKEN, accountId: 'local-simulator', appOrigin: app.origin };
  } catch { throw new PaymentError('not_configured'); }
}
export class MockGateway implements Gateway {
  readonly provider = 'mock'; readonly testMode = true; readonly paymentFormat = 'local-mock-v1'; readonly createReplayWindowMs = 23 * 60 * 60_000;
  readonly accountId: string; readonly appOrigin: string;
  constructor(private config: MockConfig, private fetcher: typeof fetch = fetch) { this.accountId = config.accountId; this.appOrigin = config.appOrigin; }
  private async request(path: string, body?: Prisma.InputJsonValue, key?: string) {
    try {
      const response = await this.fetcher(new URL(path, this.config.baseUrl), { method: body ? 'POST' : 'GET', headers: { 'Content-Type': 'application/json', 'X-Mock-Key': this.config.token, ...(key ? { 'Idempotence-Key': key } : {}) }, body: body ? JSON.stringify(body) : undefined, redirect: 'error', signal: AbortSignal.timeout(15000), cache: 'no-store' });
      if (!response.ok) throw new PaymentError('unavailable');
      return await response.json();
    } catch (error) { if (error instanceof PaymentError) throw error; throw new PaymentError('unavailable'); }
  }
  preparePayment(intent: PaymentIntent) { return { format: this.paymentFormat, body: intent as unknown as Prisma.InputJsonValue }; }
  async createPayment(body: Prisma.InputJsonValue, key: string) { return parsePayment(await this.request('payments', body, key)); }
  async getPayment(id: string) { return parsePayment(await this.request(`payments/${encodeURIComponent(id)}`)); }
  validateConfirmationUrl(value: string) {
    const url = new URL(value), base = new URL(this.config.baseUrl);
    if (url.origin !== base.origin || url.username || url.password || !/^\/mock\/checkout\/[^/]+$/.test(url.pathname)) throw new PaymentError('invalid_response');
    return url.href;
  }
  readonly refunds = {
    format: 'local-mock-refund-v1', createReplayWindowMs: 23 * 60 * 60_000,
    prepare: (intent: RefundIntent) => ({ format: 'local-mock-refund-v1', body: intent as unknown as Prisma.InputJsonValue }),
    create: async (body: Prisma.InputJsonValue, key: string) => parseRefund(await this.request('refunds', body, key)),
    get: async (id: string) => parseRefund(await this.request(`refunds/${encodeURIComponent(id)}`)),
    findByReference: async (id: string) => { const result = await this.request(`refunds/by-reference/${encodeURIComponent(id)}`); return result === null ? null : parseRefund(result); },
  };
}
