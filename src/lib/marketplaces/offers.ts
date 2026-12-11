import { z } from 'zod';
import type { PrismaClient } from '@/generated/prisma/client';
const reference = z.string().trim().min(1).max(128).refine(value => !/[\x00-\x1f\x7f]/.test(value));
export const offerInput = z.object({ channel: z.enum(['YANDEX_MARKET', 'WB_DIGITAL']), channelAccountId: reference, externalOfferId: reference, planId: z.uuid() }).strict();
export class OfferError extends Error { constructor(readonly kind: 'forbidden' | 'conflict' | 'invalid') { super(kind); } }
async function owner(db: Pick<PrismaClient, 'user'>, actorId: string) {
  if ((await db.user.findUnique({ where: { id: actorId }, select: { role: true } }))?.role !== 'ADMIN') throw new OfferError('forbidden');
}
export async function listOffers(db: PrismaClient, actorId: string) {
  await owner(db, actorId);
  return db.marketplaceOffer.findMany({ orderBy: [{ channel: 'asc' }, { channelAccountId: 'asc' }, { externalOfferId: 'asc' }], take: 500, select: { id: true, channel: true, channelAccountId: true, externalOfferId: true, planId: true, enabled: true, updatedAt: true, plan: { select: { name: true, supplierActive: true, published: true } } } });
}
export async function saveOffer(db: PrismaClient, actorId: string, raw: unknown) {
  const parsed = offerInput.safeParse(raw); if (!parsed.success) throw new OfferError('invalid');
  const input = parsed.data;
  return db.$transaction(async tx => {
    await owner(tx, actorId);
    const key = `${input.channel}:${input.channelAccountId}:${input.externalOfferId}`;
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`offer:${key}`}, 0))`;
    if (!await tx.plan.findUnique({ where: { id: input.planId }, select: { id: true } })) throw new OfferError('invalid');
    const previous = await tx.marketplaceOffer.findUnique({ where: { channel_channelAccountId_externalOfferId: { channel: input.channel, channelAccountId: input.channelAccountId, externalOfferId: input.externalOfferId } } });
    // Never silently retarget an external product to a different purchased package.
    if (previous && previous.planId !== input.planId) throw new OfferError('conflict');
    if (previous) return { id: previous.id };
    const row = await tx.marketplaceOffer.create({ data: { ...input, enabled: false } });
    await tx.auditLog.create({ data: { actorId, action: 'marketplace.offer_created', entityType: 'MarketplaceOffer', entityId: row.id } });
    return { id: row.id };
  });
}
export async function removeDraftOffer(db: PrismaClient, actorId: string, id: string) {
  if (!z.uuid().safeParse(id).success) throw new OfferError('invalid');
  return db.$transaction(async tx => {
    await owner(tx, actorId);
    const row = await tx.marketplaceOffer.findUnique({ where: { id } }); if (!row) throw new OfferError('invalid');
    const key = `${row.channel}:${row.channelAccountId}:${row.externalOfferId}`;
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`offer:${key}`}, 0))`;
    // Once any orders exist for this merchant, retain mapping history for reconciliation.
    if (row.enabled || await tx.order.count({ where: { channel: row.channel, channelAccountId: { in: [row.channelAccountId, ...(row.channel === 'YANDEX_MARKET' ? [`mock-yandex:${row.channelAccountId}`] : [])] } } })) throw new OfferError('conflict');
    const deleted = await tx.marketplaceOffer.deleteMany({ where: { id, enabled: false } }); if (!deleted.count) throw new OfferError('conflict');
    await tx.auditLog.create({ data: { actorId, action: 'marketplace.offer_draft_removed', entityType: 'MarketplaceOffer', entityId: id } });
    return { removed: true };
  });
}
