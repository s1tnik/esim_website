import { createHash } from 'node:crypto';
import { z } from 'zod';
import type { Prisma, PrismaClient, Order } from '@/generated/prisma/client';
import { allocate, sum } from '@/lib/pricing/money';
import { publicTariffDetails } from '@/lib/catalog/details';
import { prepareYandexDigitalGoods } from './yandex-digital';
const reference = z.string().regex(/^[1-9]\d{0,15}$/).refine(value => Number.isSafeInteger(Number(value)));
const minor = z.number().int().positive().max(2147483647);
const line = z.object({ id: reference, offerId: z.string().min(1).max(128), quantity: z.number().int().min(1).max(100), cashMinor: minor }).strict();
const inputSchema = z.object({ simulationKey: z.uuid(), campaignId: reference, orderId: reference, fake: z.literal(true), status: z.literal('PROCESSING'), paymentType: z.literal('PREPAID'), deliveryType: z.enum(['EMAIL', 'ACTIVATION_CODE']), currency: z.literal('RUB'), processingAt: z.iso.datetime(), activateTill: z.string(), items: z.array(line).min(1).max(100) }).strict();
const snapshotSchema = z.object({ source: z.literal('local-yandex-simulator-v1'), fingerprint: z.string().regex(/^[a-f0-9]{64}$/), input: inputSchema }).strict();
export class MarketSimulationError extends Error { constructor(readonly kind: 'disabled' | 'forbidden' | 'invalid' | 'conflict' | 'mapping_missing' | 'expired') { super(kind); } }
export function requireMarketSimulation(env: Record<string, string | undefined> = process.env) {
  try { const url = new URL(env.APP_URL ?? ''); if (env.NODE_ENV === 'production' || env.MARKETPLACE_MODE !== 'mock' || url.protocol !== 'http:' || !['localhost', '127.0.0.1', '[::1]'].includes(url.hostname) || url.username || url.password || url.pathname !== '/' || url.search || url.hash) throw new Error(); }
  catch { throw new MarketSimulationError('disabled'); }
}
export function mockMarketSnapshot(order: Pick<Order, 'channel' | 'channelAccountId' | 'externalOrderId' | 'pricingSnapshot'>) {
  const parsed = snapshotSchema.safeParse(order.pricingSnapshot);
  if (!parsed.success || order.channel !== 'YANDEX_MARKET' || order.channelAccountId !== `mock-yandex:${parsed.data.input.campaignId}` || order.externalOrderId !== parsed.data.input.orderId || parsed.data.fingerprint !== createHash('sha256').update(JSON.stringify(parsed.data.input)).digest('hex')) throw new MarketSimulationError('invalid');
  return parsed.data;
}
export function parseMockMarketOrder(raw: unknown, now = new Date()) {
  const result = inputSchema.safeParse(raw); if (!result.success) throw new MarketSimulationError('invalid');
  const data = result.data, ids = new Set<string>();
  if (new Date(data.processingAt).getTime() > now.getTime() || data.items.reduce((n, item) => n + item.quantity, 0) > 100) throw new MarketSimulationError('invalid');
  for (const item of data.items) {
    if (ids.has(item.id) || item.cashMinor < item.quantity) throw new MarketSimulationError('invalid'); ids.add(item.id);
  }
  try { prepareYandexDigitalGoods([{ id: 1, quantity: 1, codes: ['mock-validation-only'], instruction: 'Проверка', activateTill: data.activateTill }], now); } catch { throw new MarketSimulationError('invalid'); }
  if (sum(data.items.map(item => item.cashMinor)) > 2147483647) throw new MarketSimulationError('invalid');
  data.items.sort((a, b) => Number(a.id) - Number(b.id));
  return data;
}
export async function importMockYandexOrder(db: PrismaClient, actorId: string, raw: unknown, now = new Date()) {
  return db.$transaction(tx => importMockYandexOrderInTransaction(tx, actorId, raw, now));
}
export async function importMockYandexOrderInTransaction(tx: Prisma.TransactionClient, actorId: string, raw: unknown, now = new Date()) {
  requireMarketSimulation(); const input = parseMockMarketOrder(raw, now);
  const fingerprint = createHash('sha256').update(JSON.stringify(input)).digest('hex'), account = `mock-yandex:${input.campaignId}`;
    if ((await tx.user.findUnique({ where: { id: actorId }, select: { role: true } }))?.role !== 'ADMIN') throw new MarketSimulationError('forbidden');
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`market-import:${account}:${input.orderId}`}, 0))`;
    const previous = await tx.order.findFirst({ where: { channel: 'YANDEX_MARKET', channelAccountId: account, externalOrderId: input.orderId } });
    if (previous) { if (mockMarketSnapshot(previous).fingerprint !== fingerprint) throw new MarketSimulationError('conflict'); return { id: previous.id, reused: true }; }
    const dueAt = new Date(new Date(input.processingAt).getTime() + 30 * 60000);
    if (dueAt <= now) throw new MarketSimulationError('expired');
    const items: Prisma.OrderItemCreateWithoutOrderInput[] = [];
    for (const offerId of [...new Set(input.items.map(item => item.offerId))].sort()) {
      const lock = `offer:YANDEX_MARKET:${input.campaignId}:${offerId}`;
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${lock}, 0))`;
    }
    for (const item of input.items) {
      const mapping = await tx.marketplaceOffer.findUnique({ where: { channel_channelAccountId_externalOfferId: { channel: 'YANDEX_MARKET', channelAccountId: input.campaignId, externalOfferId: item.offerId } }, include: { plan: true } });
      if (!mapping) throw new MarketSimulationError('mapping_missing');
      const plan = mapping.plan, shares = allocate(item.cashMinor, Array(item.quantity).fill(1));
      // Draft mappings may be exercised only here. Commercial availability is not asserted by this simulator.
      for (let unitIndex = 0; unitIndex < item.quantity; unitIndex++) items.push({ position: items.length, externalItemId: item.id, unitIndex, plan: { connect: { id: plan.id } }, supplier: 'mock', supplierPlanId: plan.supplierPlanId, planName: plan.name, unitPriceMinor: shares[unitIndex], cashPaidMinor: shares[unitIndex], durationDays: plan.durationDays, dataAllowanceMb: plan.dataAllowanceMb, isDaily: plan.isDaily, tariffSnapshot: publicTariffDetails(plan) });
    }
    const order = await tx.order.create({ data: { channel: 'YANDEX_MARKET', channelAccountId: account, externalOrderId: input.orderId, status: 'PAID', paidAt: new Date(input.processingAt), totalMinor: sum(input.items.map(item => item.cashMinor)), currency: input.currency, expiresAt: dueAt, pricingSnapshot: { source: 'local-yandex-simulator-v1', fingerprint, input }, items: { create: items } }, include: { items: { select: { id: true } } } });
    await tx.outbox.createMany({ data: order.items.map(item => ({ topic: 'marketplace.provision.mock', aggregateId: item.id, dedupKey: `marketplace:mock:provision:${item.id}` })) });
    await tx.auditLog.create({ data: { actorId, action: 'marketplace.mock_order_imported', entityType: 'Order', entityId: order.id } });
    return { id: order.id, reused: false };
}
