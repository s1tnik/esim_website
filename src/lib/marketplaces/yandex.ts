import { z } from 'zod';
const identifier = z.number().int().positive().max(Number.MAX_SAFE_INTEGER);
const orderSchema = z.object({ orderId: identifier, campaignId: identifier, status: z.string().min(1), programType: z.string(), fake: z.boolean(), paymentType: z.string().optional(), cancelRequested: z.boolean().optional(), items: z.array(z.object({ id: identifier, offerId: z.string().min(1).max(128), count: z.number().int().min(1).max(5000) })).max(100), delivery: z.object({ type: z.string(), digitalGoods: z.object({ type: z.string() }).nullish() }) });
const pageSchema = z.object({ orders: z.array(orderSchema).max(50), paging: z.object({ nextPageToken: z.string().min(1).max(4096).optional() }).optional() });
export class YandexError extends Error { constructor(readonly kind: 'not_configured' | 'unavailable' | 'invalid_response') { super(kind); } }
export function yandexConfig(env: Record<string, string | undefined> = process.env) {
  const businessId = Number(env.YANDEX_MARKET_BUSINESS_ID), campaignId = Number(env.YANDEX_MARKET_CAMPAIGN_ID);
  if (env.YANDEX_MARKET_MODE !== 'read-only' || !identifier.safeParse(businessId).success || !identifier.safeParse(campaignId).success || !env.YANDEX_MARKET_API_KEY || /[\x00-\x20\x7f]/.test(env.YANDEX_MARKET_API_KEY)) throw new YandexError('not_configured');
  return { businessId, campaignId, apiKey: env.YANDEX_MARKET_API_KEY };
}
export class YandexOrdersReader {
  constructor(private config: ReturnType<typeof yandexConfig>, private fetcher: typeof fetch = fetch) {}
  async page(fake: boolean, pageToken?: string) {
    if (typeof fake !== 'boolean' || (pageToken !== undefined && (!pageToken || pageToken.length > 4096))) throw new YandexError('invalid_response');
    const url = new URL(`https://api.partner.market.yandex.ru/v1/businesses/${this.config.businessId}/orders`);
    url.searchParams.set('limit', '50'); if (pageToken) url.searchParams.set('pageToken', pageToken);
    let raw: unknown;
    try {
      const response = await this.fetcher(url, { method: 'POST', headers: { 'Api-Key': this.config.apiKey, 'Content-Type': 'application/json' }, body: JSON.stringify({ campaignIds: [this.config.campaignId], programTypes: ['DBS'], fake }), redirect: 'error', signal: AbortSignal.timeout(15000), cache: 'no-store' });
      if (!response.ok) throw new YandexError('unavailable'); raw = await response.json();
    } catch { throw new YandexError('unavailable'); }
    const parsed = pageSchema.safeParse(raw); if (!parsed.success) throw new YandexError('invalid_response');
    if (parsed.data.orders.some(order => order.campaignId !== this.config.campaignId || order.fake !== fake || order.programType !== 'DBS')) throw new YandexError('invalid_response');
    // Strip contacts and unused external fields at the boundary. This does not certify payment or enqueue procurement.
    return { orders: parsed.data.orders.map(order => ({ ...order, digitalDeliverySupported: order.delivery.type === 'DIGITAL' && ['EMAIL', 'ACTIVATION_CODE'].includes(order.delivery.digitalGoods?.type ?? 'EMAIL'), processing: order.status === 'PROCESSING' && order.paymentType === 'PREPAID' && !order.cancelRequested })), nextPageToken: parsed.data.paging?.nextPageToken ?? null };
  }
}
