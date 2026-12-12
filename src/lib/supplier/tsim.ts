import 'server-only';
import { z } from 'zod';
import { tsimHeaders } from './signature';
import { TSIM_SANDBOX_URL } from './config';

const envelope = z.object({ code: z.number(), msg: z.string(), result: z.unknown() });
const subscription = z.object({ topup_id: z.string().min(1) });
const detail = z.object({
  topup_id: z.string(), device_ids: z.array(z.string()).optional(),
  lpa_str: z.array(z.string()).optional(), qrcode: z.array(z.string()).optional(),
  ios_esim_install_link: z.array(z.string()).optional(),
  android_esim_install_link: z.array(z.string()).optional(),
  success_number: z.number().optional(),
}).passthrough();
const usage = z.object({
  topup_id: z.string(), device_id: z.string(), status: z.string(),
  data_usage: z.string().optional(), is_daily: z.boolean().optional(),
  expire_time: z.string().optional(), active_time: z.string().optional(),
}).passthrough();

export class TsimError extends Error {
  constructor(public readonly kind: 'configuration' | 'transport' | 'rejected' | 'invalid_response', public readonly httpStatus?: number, public readonly providerCode?: number) {
    super(`TSim: ${kind}`);
  }
}

export class TsimClient {
  constructor(private readonly config: {
    account: string; secret: string; baseUrl?: string; allowPurchases?: boolean;
  }) {}

  private async request(path: string, method: 'GET' | 'POST', params: Record<string, string | number>, timeoutMs = 15_000) {
    if (!this.config.account || !this.config.secret) throw new TsimError('configuration');
    const url = new URL(path, this.config.baseUrl ?? TSIM_SANDBOX_URL);
    if (url.protocol !== 'https:') throw new TsimError('configuration');
    if (method === 'GET') for (const [key, value] of Object.entries(params)) url.searchParams.set(key, String(value));
    // Never retry mutations here: a timeout can mean the supplier already charged the account.
    let response: Response;
    try {
      response = await fetch(url, {
        method, headers: tsimHeaders(this.config.account, this.config.secret),
        body: method === 'POST' ? JSON.stringify(params) : undefined,
        signal: AbortSignal.timeout(timeoutMs), cache: 'no-store', redirect: 'error',
      });
    } catch { throw new TsimError('transport'); }
    if (!response.ok) throw new TsimError('transport', response.status);
    let data;
    try { data = envelope.parse(await response.json()); }
    catch { throw new TsimError('invalid_response'); }
    if (data.code !== 1) throw new TsimError('rejected', response.status, data.code);
    return data.result;
  }

  // Production pages of up to 100 records were validated through the pinned VM.
  listPlans(pageNo = 1, pageSize = 100): Promise<unknown> {
    if (!Number.isInteger(pageNo) || pageNo < 1 || !Number.isInteger(pageSize) || pageSize < 1 || pageSize > 100) throw new TsimError('configuration');
    return this.request('/tsim/v2/dataplanList', 'GET', { pageNo, pageSize, type: 'esim', all_column: 1 }, 30_000);
  }

  planInfo(planId: string): Promise<unknown> {
    return this.request('/tsim/v2/dataplanInfo', 'GET', { channel_dataplan_id: planId }, 30_000);
  }

  async subscribe(input: { planId: string; orderId: string; activationDate?: string }) {
    if (!this.config.allowPurchases) throw new TsimError('configuration');
    const result = await this.request('/tsim/v1/esimSubscribe', 'POST', {
      number: 1, channel_dataplan_id: input.planId, custom_order_no: input.orderId,
      ...(input.activationDate ? { scheduled_activation_date: input.activationDate } : {}),
    });
    return subscription.parse(result);
  }

  async orderDetail(topupId: string) {
    return detail.parse(await this.request('/tsim/v1/topupDetail', 'POST', { topup_id: topupId }));
  }

  async orderByReference(orderItemId: string, planId: string) {
    return detail.parse(await this.request('/tsim/v1/getOrderInfoByCustomOrderNo', 'POST', { custom_order_no: orderItemId, channel_dataplan_id: planId }));
  }

  async deviceUsage(deviceId: string, topupId: string) {
    return usage.parse(await this.request('/tsim/v1/deviceDetail', 'POST', { device_id: deviceId, topup_id: topupId }));
  }
}
