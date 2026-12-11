import { z } from 'zod';
import type { Prisma } from '@/generated/prisma/client';
import { PaymentError } from './config';
const reference = z.string().min(1).max(128).refine(value => value.trim() === value && !/[\x00-\x1f\x7f]/.test(value));
const money = z.number().int().positive().max(2_147_483_647);
export const paymentState = z.object({ provider: reference, accountId: reference, id: reference, orderId: z.uuid(), attemptId: z.uuid(), amountMinor: money, currency: z.string().regex(/^[A-Z]{3}$/), testMode: z.boolean(), status: z.enum(['PENDING', 'AUTHORIZED', 'SUCCEEDED', 'CANCELED']), settled: z.boolean(), confirmationUrl: z.string().url().nullable() }).strict();
export const refundState = z.object({ provider: reference, accountId: reference, id: reference, paymentId: reference, refundId: z.uuid(), amountMinor: money, currency: z.string().regex(/^[A-Z]{3}$/), testMode: z.boolean(), status: z.enum(['PENDING', 'SUCCEEDED', 'CANCELED']) }).strict();
export type PaymentState = z.infer<typeof paymentState>;
export type RefundState = z.infer<typeof refundState>;
export type PaymentIntent = { version: 1; orderId: string; attemptId: string; amountMinor: number; currency: 'RUB'; description: string; returnUrl: string; email: string; items: { id: string; title: string; amountMinor: number; quantity: 1 }[] };
export type RefundIntent = { version: 1; refundId: string; paymentId: string; amountMinor: number; currency: string; items: { orderItemId: string; amountMinor: number }[] };
export type Prepared = { format: string; body: Prisma.InputJsonValue };
export interface Gateway {
  readonly provider: string;
  readonly accountId: string;
  readonly testMode: boolean;
  readonly appOrigin: string;
  readonly paymentFormat: string;
  // Zero means an uncertain create must be reconciled, never replayed.
  readonly createReplayWindowMs: number;
  preparePayment(intent: PaymentIntent): Prepared;
  createPayment(body: Prisma.InputJsonValue, key: string): Promise<PaymentState>;
  getPayment(id: string): Promise<PaymentState>;
  validateConfirmationUrl(url: string): string;
  readonly refunds?: {
    format: string;
    createReplayWindowMs: number;
    prepare(intent: RefundIntent): Prepared;
    create(body: Prisma.InputJsonValue, key: string): Promise<RefundState>;
    get(id: string): Promise<RefundState>;
    findByReference?(refundId: string): Promise<RefundState | null>;
  };
}
export function parsePayment(value: unknown): PaymentState {
  const result = paymentState.safeParse(value); if (!result.success) throw new PaymentError('invalid_response'); return result.data;
}
export function parseRefund(value: unknown): RefundState {
  const result = refundState.safeParse(value); if (!result.success) throw new PaymentError('invalid_response'); return result.data;
}
export function parseMinor(value: string) {
  if (!/^\d+\.\d{2}$/.test(value)) throw new PaymentError('invalid_response');
  const [whole, fraction] = value.split('.'), amount = BigInt(whole) * 100n + BigInt(fraction);
  if (amount <= 0n || amount > 2147483647n) throw new PaymentError('invalid_response');
  return Number(amount);
}
