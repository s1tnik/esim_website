import { createHash } from 'node:crypto';
import type { PrismaClient } from '@/generated/prisma/client';
export type MockMarketReceipt = { id: string; hash: string; delivered: boolean };
export interface MarketMockGateway {
  readonly provider: 'local-yandex-simulator';
  submit(account: string, order: string, body: unknown): Promise<MockMarketReceipt>;
  find(account: string, order: string): Promise<MockMarketReceipt | null>;
}
export const digitalPayloadHash = (body: unknown) => createHash('sha256').update(JSON.stringify(body)).digest('hex');
// A durable local mailbox. It records only a digest, never activation codes. No external API is called.
export class LocalMarketGateway implements MarketMockGateway {
  readonly provider = 'local-yandex-simulator';
  constructor(private db: PrismaClient) {}
  async submit(account: string, order: string, body: unknown) {
    const hash = digitalPayloadHash(body), where = { provider: this.provider, accountId: account, dedupKey: order };
    const row = await this.db.webhookEvent.upsert({ where: { provider_accountId_dedupKey: where }, create: { ...where, eventType: 'mock.digital.accepted', referenceId: hash }, update: {} });
    if (row.referenceId !== hash) throw new Error('MOCK_DELIVERY_CONFLICT');
    return { id: row.id, hash, delivered: Boolean(row.processedAt) };
  }
  async find(account: string, order: string) {
    const row = await this.db.webhookEvent.findUnique({ where: { provider_accountId_dedupKey: { provider: this.provider, accountId: account, dedupKey: order } } });
    if (!row) return null;
    // A separate poll simulates confirmation, distinct from accepting the delivery request.
    await this.db.webhookEvent.update({ where: { id: row.id }, data: { processedAt: row.processedAt ?? new Date() } });
    return { id: row.id, hash: row.referenceId, delivered: true };
  }
}
