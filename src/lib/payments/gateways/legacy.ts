import type { Prisma } from '@/generated/prisma/client';
import type { PaymentConfig } from '../config';
import type { Gateway, PaymentIntent, PaymentState } from '../contracts';
import { parseMinor } from '../contracts';
import { minorValue, safeConfirmationUrl, type CreatePaymentBody, type PaymentGateway, type ProviderPayment } from '../yookassa';
export function normalizeLegacy(raw: ProviderPayment): PaymentState {
  return { provider: 'yookassa', accountId: raw.recipient.account_id, id: raw.id, orderId: raw.metadata.order_id, attemptId: raw.metadata.local_payment_id,
    amountMinor: parseMinor(raw.amount.value), currency: raw.amount.currency, testMode: raw.test, status: raw.status === 'waiting_for_capture' ? 'AUTHORIZED' : raw.status.toUpperCase() as PaymentState['status'], settled: raw.paid, confirmationUrl: raw.confirmation?.confirmation_url ?? null };
}
export class LegacyGateway implements Gateway {
  readonly provider = 'yookassa'; readonly testMode = true; readonly paymentFormat = 'yookassa-v3-test';
  readonly createReplayWindowMs = 23 * 60 * 60_000;
  readonly accountId: string; readonly appOrigin: string;
  constructor(private config: PaymentConfig, private client: PaymentGateway) { this.accountId = config.shopId; this.appOrigin = config.appOrigin; }
  preparePayment(intent: PaymentIntent) {
    const body: CreatePaymentBody = { amount: { value: minorValue(intent.amountMinor), currency: intent.currency }, capture: true, description: intent.description,
      confirmation: { type: 'redirect', return_url: intent.returnUrl }, metadata: { order_id: intent.orderId, local_payment_id: intent.attemptId }, receipt: { customer: { email: intent.email }, items: intent.items.map(item => ({ description: item.title.slice(0, 128), quantity: item.quantity, measure: 'piece', amount: { value: minorValue(item.amountMinor), currency: intent.currency }, vat_code: this.config.vatCode, payment_mode: this.config.paymentMode, payment_subject: this.config.subject })) } };
    return { format: this.paymentFormat, body: body as unknown as Prisma.InputJsonValue };
  }
  async createPayment(body: Prisma.InputJsonValue, key: string) { return normalizeLegacy(await this.client.create(body as unknown as CreatePaymentBody, key)); }
  async getPayment(id: string) { return normalizeLegacy(await this.client.get(id)); }
  validateConfirmationUrl(url: string) { return safeConfirmationUrl(url, this.config); }
}
