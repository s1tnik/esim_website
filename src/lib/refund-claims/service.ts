import { createHash } from 'node:crypto';
import type { PrismaClient, Prisma, Role } from '@/generated/prisma/client';
import { orderAccessWhere, type BuyerAccess } from '@/lib/checkout/access';
import { lockLoyalty, reverseItemBonuses } from '@/lib/loyalty/ledger';
import { requestRefundInTransaction } from '@/lib/payments/refunds';
import type { Gateway } from '@/lib/payments/contracts';
import { buyerClaimInput, staffClaimInput, claimChangeInput } from './input';
import { calendarDeadline, configuredShopTimeZone } from './time';
export class ClaimError extends Error { constructor(readonly kind: 'forbidden' | 'not_found' | 'invalid' | 'conflict' | 'expired' | 'unavailable' | 'not_configured') { super(kind); } }
export function submissionWindow(paidAt: Date | null, frozenZone: string | null, now: Date) {
  const timeZone = configuredShopTimeZone({ SHOP_TIME_ZONE: frozenZone ?? process.env.SHOP_TIME_ZONE });
  if (!paidAt || !timeZone) return null;
  const submitBefore = calendarDeadline(paidAt, 14, timeZone);
  return { timeZone, submitBefore, open: now >= paidAt && now < submitBefore };
}
async function role(tx: Prisma.TransactionClient, id: string) { const user = await tx.user.findUnique({ where: { id }, select: { role: true } }); if (!user || !['ADMIN','SUPPORT'].includes(user.role)) throw new ClaimError('forbidden'); return user.role; }
const verified = (order: { totalMinor: number; currency: string; payments: { status: string; verifiedAt: Date | null; providerPaymentId: string | null; amountMinor: number; currency: string }[] }) => order.payments.some(p => ['SUCCEEDED','REFUNDED'].includes(p.status) && p.verifiedAt && p.providerPaymentId && p.amountMinor === order.totalMinor && p.currency === order.currency);
export async function createRefundClaim(db: PrismaClient, actor: { kind: 'buyer'; access: BuyerAccess } | { kind: 'staff'; userId: string }, orderId: string, raw: unknown, now = new Date()) {
  const parsed = actor.kind === 'buyer' ? buyerClaimInput.safeParse(raw) : staffClaimInput.safeParse(raw); if (!parsed.success) throw new ClaimError('invalid'); const data = parsed.data;
  const fingerprint = createHash('sha256').update(JSON.stringify([actor, orderId, data])).digest('hex');
  return db.$transaction(async tx => {
    let actorId: string | null = actor.kind === 'staff' ? actor.userId : actor.access.userId ?? null, actorRole: Role = 'BUYER';
    if (actor.kind === 'staff') actorRole = await role(tx, actor.userId);
    else if (actorId) { const user = await tx.user.findUnique({ where: { id: actorId }, select: { role: true } }); if (!user) throw new ClaimError('forbidden'); actorRole = user.role; }
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`claim-request:${data.requestKey}`}, 0))`;
    await tx.$queryRaw`SELECT id FROM "Order" WHERE id = ${orderId}::uuid FOR UPDATE`;
    const order = await tx.order.findFirst({ where: { id: orderId, ...(actor.kind === 'buyer' ? orderAccessWhere(actor.access) : {}) }, include: { payments: true, items: { include: { refundItems: { where: { status: 'RESERVED' } } } } } });
    if (!order) throw new ClaimError('not_found');
    const replay = await tx.refundClaimEvent.findUnique({ where: { requestKey: data.requestKey } }); if (replay) { if (replay.fingerprint !== fingerprint) throw new ClaimError('conflict'); return { id: replay.claimId }; }
    if (order.channel !== 'WEBSITE' || !order.paidAt || !verified(order)) throw new ClaimError('unavailable');
    const firstContactAt = actor.kind === 'staff' && 'firstContactAt' in data ? new Date(String(data.firstContactAt)) : now;
    const window = submissionWindow(order.paidAt, order.refundTimeZone, firstContactAt); if (!window) throw new ClaimError('not_configured'); if (!window.open || firstContactAt > now) throw new ClaimError('expired');
    const item = order.items.find(item => item.id === data.orderItemId); if (!item) throw new ClaimError('not_found');
    if (item.refundedAt || item.refundItems.length || await tx.refundClaim.count({ where: { orderItemId: item.id } })) throw new ClaimError('conflict');
    if (order.userId) await lockLoyalty(tx, order.userId);
    const claim = await tx.refundClaim.create({ data: { orderId, orderItemId: item.id, category: data.category, reason: data.reason, source: actor.kind === 'staff' ? 'STAFF' : 'BUYER', createdById: actorId, firstContactAt, submitBefore: window.submitBefore, reviewBefore: calendarDeadline(firstContactAt, 10, window.timeZone), timeZone: window.timeZone, cashMinor: item.cashPaidMinor ?? item.unitPriceMinor, currency: order.currency } });
    await tx.refundClaimEvent.create({ data: { claimId: claim.id, revision: 1, type: 'REQUESTED', actorId, actorRole, requestKey: data.requestKey, fingerprint, eventKey: `claim-request:${data.requestKey}` } });
    await tx.auditLog.create({ data: { actorId, action: 'refund_claim.created', entityType: 'RefundClaim', entityId: claim.id } });
    return { id: claim.id };
  });
}
export async function changeRefundClaim(db: PrismaClient, actorId: string, raw: unknown, gateway?: Gateway, now = new Date()) {
  const parsed = claimChangeInput.safeParse(raw); if (!parsed.success) throw new ClaimError('invalid'); const data = parsed.data;
  const fingerprint = createHash('sha256').update(JSON.stringify([actorId, data])).digest('hex');
  return db.$transaction(async tx => {
    const actorRole = await role(tx, actorId); if (!['review','note'].includes(data.action) && actorRole !== 'ADMIN') throw new ClaimError('forbidden');
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`claim-request:${data.requestKey}`}, 0))`;
    if (data.action === 'fund') await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`refund-key:${data.requestKey}`}, 0))`;
    const ref = await tx.refundClaim.findUnique({ where: { id: data.id }, select: { orderId: true } }); if (!ref) throw new ClaimError('not_found');
    await tx.$queryRaw`SELECT id FROM "Order" WHERE id = ${ref.orderId}::uuid FOR UPDATE`;
    const replay = await tx.refundClaimEvent.findUnique({ where: { requestKey: data.requestKey } }); if (replay) { if (replay.fingerprint !== fingerprint) throw new ClaimError('conflict'); return { id: replay.claimId }; }
    const claim = await tx.refundClaim.findUniqueOrThrow({ where: { id: data.id }, include: { order: true, orderItem: { include: { refundItems: { where: { status: 'RESERVED' } } } }, refund: true } });
    if (claim.revision !== data.expectedRevision) throw new ClaimError('conflict');
    if (claim.order.userId) await lockLoyalty(tx, claim.order.userId);
    const revision = claim.revision + 1; let patch: Prisma.RefundClaimUpdateInput = { revision }, type: string = data.action.toUpperCase(), refundId = claim.refundId, publicMessage: string | null = null;
    if (data.action === 'review') { if (claim.status !== 'OPEN') throw new ClaimError('conflict'); patch.status = 'IN_REVIEW'; }
    else if (data.action === 'note') { if (!data.message) throw new ClaimError('invalid'); }
    else if (data.action === 'approve' || data.action === 'reject') {
      if (!['OPEN','IN_REVIEW'].includes(claim.status) || data.action === 'reject' && !data.message) throw new ClaimError('conflict');
      patch = { ...patch, status: data.action === 'approve' ? 'APPROVED' : 'REJECTED', decidedAt: now, publicDecision: data.message || null }; publicMessage = data.message || null;
    } else if (data.action === 'reopen') {
      if (!['APPROVED','REJECTED'].includes(claim.status) || claim.orderItem.refundedAt || claim.refund && !(claim.refund.status === 'CANCELED' && claim.refund.verifiedAt)) throw new ClaimError('conflict');
      patch = { ...patch, status: 'IN_REVIEW', refund: { disconnect: true }, decidedAt: null, publicDecision: data.message || null }; publicMessage = data.message || null;
    } else if (data.action === 'fund') {
      if (claim.status !== 'APPROVED' || claim.refundId || claim.orderItem.refundedAt || claim.orderItem.refundItems.length || (claim.orderItem.cashPaidMinor ?? claim.orderItem.unitPriceMinor) !== claim.cashMinor) throw new ClaimError('conflict');
      if (claim.cashMinor === 0) {
        await tx.orderItem.update({ where: { id: claim.orderItemId }, data: { refundedAt: now } }); await reverseItemBonuses(tx, claim.orderItemId, now);
        if (!await tx.orderItem.count({ where: { orderId: claim.orderId, refundedAt: null } })) await tx.order.update({ where: { id: claim.orderId }, data: { status: 'REFUNDED' } });
        patch = { ...patch, status: 'COMPLETED', completedAt: now }; type = 'ZERO_CASH_COMPLETED';
      } else {
        if (!gateway) throw new ClaimError('not_configured');
        const created = await requestRefundInTransaction(tx, actorId, { orderId: claim.orderId, itemIds: [claim.orderItemId], key: data.requestKey, reason: `Заявка LETO ${claim.id}`, expectedMinor: claim.cashMinor, claimIds: [claim.id] }, gateway);
        refundId = created.id; type = 'REFUND_QUEUED';
      }
    }
    await tx.refundClaim.update({ where: { id: claim.id }, data: patch });
    await tx.refundClaimEvent.create({ data: { claimId: claim.id, revision, type, actorId, actorRole, note: data.message || null, publicMessage, refundId, requestKey: data.requestKey, fingerprint, eventKey: `claim-action:${data.requestKey}` } });
    await tx.auditLog.create({ data: { actorId, action: `refund_claim.${data.action}`, entityType: 'RefundClaim', entityId: claim.id } });
    return { id: claim.id };
  });
}
