import { createHash, randomUUID } from 'node:crypto';
import type { PrismaClient, Prisma, Outbox } from '@/generated/prisma/client';
import { parseRefund, type Gateway, type RefundState, type RefundIntent } from './contracts';
import { lockLoyalty, reverseItemBonuses } from '@/lib/loyalty/ledger';
import { claimJob, completeJob, retryJob } from '@/lib/fulfillment/queue';
import { sum } from '@/lib/pricing/money';
export class RefundError extends Error {
  constructor(readonly kind: 'forbidden' | 'not_found' | 'unavailable' | 'conflict' | 'not_configured') { super(kind); }
}
async function owner(tx: Prisma.TransactionClient, actorId: string) {
  if ((await tx.user.findUnique({ where: { id: actorId }, select: { role: true } }))?.role !== 'ADMIN') throw new RefundError('forbidden');
}
async function lockedOrder(tx: Prisma.TransactionClient, orderId: string) {
  await tx.$queryRaw`SELECT id FROM "Order" WHERE id = ${orderId}::uuid FOR UPDATE`;
  const order = await tx.order.findUnique({ where: { id: orderId }, include: { payments: true, items: { orderBy: { position: 'asc' }, include: { refundItems: { where: { status: { not: 'RELEASED' } } } } } } });
  if (!order || order.channel !== 'WEBSITE') throw new RefundError('not_found');
  return order;
}
export async function refundPreview(db: PrismaClient, actorId: string, orderId: string) {
  return db.$transaction(async tx => {
    await owner(tx, actorId); const order = await lockedOrder(tx, orderId);
    const payments = order.payments.filter(payment => ['SUCCEEDED', 'REFUNDED'].includes(payment.status) && payment.verifiedAt && payment.providerPaymentId);
    if (!order.paidAt || payments.length !== 1) throw new RefundError('unavailable');
    const payment = payments[0];
    return { orderId, provider: payment.provider, testMode: payment.testMode, currency: payment.currency, paidMinor: payment.amountMinor, refundedMinor: payment.refundedMinor,
      items: order.items.map(item => ({ id: item.id, position: item.position, name: item.planName, cashMinor: item.cashPaidMinor ?? item.unitPriceMinor, restorePoints: item.bonusSpentPoints, cancelPoints: item.bonusEarnedPoints, refunded: Boolean(item.refundedAt), reserved: item.refundItems.some(row => row.status === 'RESERVED') })) };
  });
}
export type RefundRequestInput = { orderId: string; itemIds: string[]; key: string; reason: string; expectedMinor?: number; claimIds?: string[] };
export async function requestRefund(db: PrismaClient, actorId: string, input: RefundRequestInput, gateway: Gateway) {
  return db.$transaction(tx => requestRefundInTransaction(tx, actorId, input, gateway));
}
export async function requestRefundInTransaction(tx: Prisma.TransactionClient, actorId: string, input: RefundRequestInput, gateway: Gateway) {
  if (!input.itemIds.length || input.itemIds.length > 100 || new Set(input.itemIds).size !== input.itemIds.length || !input.reason.trim() || input.reason.length > 500) throw new RefundError('unavailable');
  const ids = [...input.itemIds].sort(), fingerprint = createHash('sha256').update(JSON.stringify(input.claimIds?.length ? [input.orderId, ids, input.reason.trim(), actorId, [...input.claimIds].sort()] : [input.orderId, ids, input.reason.trim(), actorId])).digest('hex');
    await owner(tx, actorId);
    if (!gateway.testMode || !gateway.refunds) throw new RefundError('not_configured');
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`refund-key:${input.key}`}, 0))`;
    const previous = await tx.refund.findUnique({ where: { requestKey: input.key } });
    if (previous) { if (previous.fingerprint !== fingerprint || (input.expectedMinor !== undefined && input.expectedMinor !== previous.amountMinor)) throw new RefundError('conflict'); return { id: previous.id }; }
    const order = await lockedOrder(tx, input.orderId);
    if (!order.paidAt || ['CANCELED', 'REFUNDED'].includes(order.status)) throw new RefundError('unavailable');
    const payments = order.payments.filter(payment => payment.status === 'SUCCEEDED' && payment.verifiedAt && payment.providerPaymentId && payment.amountMinor === order.totalMinor);
    if (payments.length !== 1) throw new RefundError('unavailable');
    const payment = payments[0];
    if (payment.provider !== gateway.provider || payment.providerAccountId !== gateway.accountId || payment.testMode !== gateway.testMode) throw new RefundError('not_configured');
    const selected = order.items.filter(item => ids.includes(item.id));
    if (selected.length !== ids.length || selected.some(item => item.refundedAt || item.refundItems.length)) throw new RefundError('conflict');
    const claims = await tx.refundClaim.findMany({ where: { orderItemId: { in: ids } }, select: { id: true, status: true, refundId: true } });
    const claimIds = [...(input.claimIds ?? [])].sort();
    if (JSON.stringify(claims.map(claim => claim.id).sort()) !== JSON.stringify(claimIds) || claims.some(claim => claim.status !== 'APPROVED' || claim.refundId)) throw new RefundError('conflict');
    const amountMinor = sum(selected.map(item => item.cashPaidMinor ?? item.unitPriceMinor));
    if (input.expectedMinor !== undefined && input.expectedMinor !== amountMinor) throw new RefundError('conflict');
    const reserved = await tx.refund.aggregate({ where: { paymentId: payment.id, status: { in: ['PENDING', 'PROCESSING', 'UNKNOWN', 'NEEDS_REVIEW'] } }, _sum: { amountMinor: true } });
    if (amountMinor <= 0 || payment.refundedMinor + (reserved._sum.amountMinor ?? 0) + amountMinor > payment.amountMinor) throw new RefundError('unavailable');
    const id = randomUUID(), intent: RefundIntent = { version: 1, refundId: id, paymentId: payment.providerPaymentId!, amountMinor, currency: payment.currency, items: selected.map(item => ({ orderItemId: item.id, amountMinor: item.cashPaidMinor ?? item.unitPriceMinor })) };
    const prepared = gateway.refunds.prepare(intent);
    if (prepared.format !== gateway.refunds.format) throw new RefundError('not_configured');
    await tx.refund.create({ data: { id, orderId: order.id, paymentId: payment.id, actorId, requestKey: input.key, fingerprint, idempotencyKey: randomUUID(), provider: gateway.provider, providerAccountId: gateway.accountId, amountMinor, currency: payment.currency, testMode: true, reason: input.reason.trim(), requestBody: prepared.body, requestFormat: prepared.format,
      items: { create: selected.map(item => ({ orderItemId: item.id, cashMinor: item.cashPaidMinor ?? item.unitPriceMinor, restorePoints: item.bonusSpentPoints, cancelPoints: item.bonusEarnedPoints })) } } });
    if (claimIds.length) await tx.refundClaim.updateMany({ where: { id: { in: claimIds } }, data: { refundId: id } });
    if (order.userId) await lockLoyalty(tx, order.userId);
    await tx.bonusLot.updateMany({ where: { orderItemId: { in: ids }, canceledAt: null, frozenAt: null }, data: { frozenAt: new Date() } });
    await tx.outbox.create({ data: { topic: 'refund.test', aggregateId: id, dedupKey: `refund:${id}` } });
    await tx.auditLog.create({ data: { actorId, action: 'refund.requested', entityType: 'Refund', entityId: id } });
    return { id };
}
async function resumeItems(tx: Prisma.TransactionClient, orderId: string, itemIds: string[]) {
  const order = await tx.order.findUniqueOrThrow({ where: { id: orderId } });
  if (order.userId) await lockLoyalty(tx, order.userId);
  for (const id of itemIds) {
    const item = await tx.orderItem.findUniqueOrThrow({ where: { id }, include: { esim: true } });
    if (item.esim || order.status === 'DELIVERED') await tx.bonusLot.updateMany({ where: { orderItemId: id, canceledAt: null }, data: { frozenAt: null } });
    // Existing profiles will be delivered by the same idempotent fulfillment job; procurement is never reset.
    const key = `refund-resume:${id}`;
    await tx.outbox.upsert({ where: { dedupKey: key }, create: { topic: 'fulfill.test', aggregateId: id, dedupKey: key }, update: {} });
    await tx.outbox.updateMany({ where: { dedupKey: key, status: { not: 'RUNNING' } }, data: { status: 'PENDING', availableAt: new Date(), completedAt: null } });
  }
}
export async function applyRefund(db: PrismaClient, incoming: RefundState, gateway: Gateway) {
  const remote = parseRefund(incoming);
  const local = await db.refund.findUnique({ where: { id: remote.refundId }, select: { id: true, orderId: true } });
  if (!local) return { ignored: true };
  return db.$transaction(async tx => {
    const order = await lockedOrder(tx, local.orderId);
    const refund = await tx.refund.findUniqueOrThrow({ where: { id: local.id }, include: { payment: true, items: true } });
    if (!gateway.refunds || !gateway.testMode || !refund.testMode || !remote.testMode || remote.provider !== gateway.provider || refund.provider !== gateway.provider || remote.accountId !== gateway.accountId || refund.providerAccountId !== gateway.accountId || refund.payment.providerAccountId !== gateway.accountId || refund.payment.provider !== gateway.provider || remote.paymentId !== refund.payment.providerPaymentId || remote.amountMinor !== refund.amountMinor || remote.currency !== refund.currency || remote.currency !== refund.payment.currency || (refund.providerRefundId && refund.providerRefundId !== remote.id)) throw new RefundError('conflict');
    if (['SUCCEEDED', 'CANCELED'].includes(refund.status)) return { ignored: false };
    if (remote.status === 'SUCCEEDED' && refund.payment.refundedMinor + refund.amountMinor > refund.payment.amountMinor) throw new RefundError('conflict');
    await tx.refund.update({ where: { id: refund.id }, data: { providerRefundId: remote.id, status: remote.status === 'PENDING' ? 'PROCESSING' : remote.status, ...(remote.status !== 'PENDING' ? { verifiedAt: new Date() } : {}), lastErrorCode: null } });
    if (remote.status === 'PENDING') return { ignored: false };
    const now = new Date();
    if (remote.status === 'CANCELED') {
      await tx.refundItem.updateMany({ where: { refundId: refund.id, status: 'RESERVED' }, data: { status: 'RELEASED' } });
      await resumeItems(tx, order.id, refund.items.map(item => item.orderItemId));
    } else {
      if (order.userId) await lockLoyalty(tx, order.userId);
      for (const row of refund.items) {
        const item = order.items.find(item => item.id === row.orderItemId);
        if (!item || item.refundedAt || (item.cashPaidMinor ?? item.unitPriceMinor) !== row.cashMinor || item.bonusSpentPoints !== row.restorePoints || item.bonusEarnedPoints !== row.cancelPoints) throw new RefundError('conflict');
        await tx.orderItem.update({ where: { id: row.orderItemId }, data: { refundedAt: now } });
        await reverseItemBonuses(tx, row.orderItemId, now);
      }
      await tx.refundItem.updateMany({ where: { refundId: refund.id }, data: { status: 'REFUNDED' } });
      const total = refund.payment.refundedMinor + refund.amountMinor;
      await tx.payment.update({ where: { id: refund.paymentId }, data: { refundedMinor: total, status: total === refund.payment.amountMinor ? 'REFUNDED' : 'SUCCEEDED' } });
      if (!await tx.orderItem.count({ where: { orderId: order.id, refundedAt: null } })) await tx.order.update({ where: { id: order.id }, data: { status: 'REFUNDED' } });
    }
    for (const claim of await tx.refundClaim.findMany({ where: { refundId: refund.id, status: 'APPROVED' } })) {
      const revision = claim.revision + 1;
      await tx.refundClaim.update({ where: { id: claim.id }, data: { revision, ...(remote.status === 'SUCCEEDED' ? { status: 'COMPLETED', completedAt: now } : {}) } });
      await tx.refundClaimEvent.create({ data: { claimId: claim.id, revision, type: remote.status === 'SUCCEEDED' ? 'REFUND_CONFIRMED' : 'REFUND_CANCELED', refundId: refund.id, eventKey: `refund-claim:${claim.id}:${refund.id}:${remote.status}` } });
    }
    await tx.auditLog.create({ data: { actorId: refund.actorId, action: `refund.${remote.status.toLowerCase()}`, entityType: 'Refund', entityId: refund.id } });
    await tx.outbox.updateMany({ where: { topic: 'refund.test', aggregateId: refund.id }, data: { status: 'COMPLETED', completedAt: now, lockToken: null, lockedUntil: null } });
    return { ignored: false };
  });
}
export async function processRefund(db: PrismaClient, gateway: Gateway, onlyRefundId?: string) {
  // Unsupported/disabled providers leave the queue untouched.
  if (!gateway.testMode || !gateway.refunds) return false;
  const matching = await db.$queryRaw<{ id: string }[]>`
    SELECT j.id FROM "Outbox" j JOIN "Refund" r ON r.id = j."aggregateId"
    WHERE j.topic = 'refund.test' AND r.provider = ${gateway.provider} AND r."providerAccountId" = ${gateway.accountId} AND r."testMode" = true
      AND (${onlyRefundId ?? null}::uuid IS NULL OR r.id = ${onlyRefundId ?? null}::uuid)
      AND j."availableAt" <= now() AND (j.status = 'PENDING' OR (j.status = 'RUNNING' AND j."lockedUntil" < now()))
    ORDER BY j."availableAt", j."createdAt" LIMIT 1`;
  if (!matching[0]) return false;
  const candidate = await db.outbox.findUniqueOrThrow({ where: { id: matching[0].id }, select: { aggregateId: true } });
  const job = await claimJob(db, 'refund.test', candidate.aggregateId); if (!job) return false;
  try { await submit(db, gateway, job); }
  catch { await db.refund.updateMany({ where: { id: job.aggregateId, status: { notIn: ['SUCCEEDED', 'CANCELED'] } }, data: { status: 'UNKNOWN', lastErrorCode: 'REFUND_OUTCOME_UNKNOWN' } }); await retryJob(db, job, 'REFUND_OUTCOME_UNKNOWN', 60000); }
  return true;
}
async function submit(db: PrismaClient, gateway: Gateway, job: Outbox) {
  const row = await db.refund.findUnique({ where: { id: job.aggregateId } }); if (!row) { await completeJob(db, job); return; }
  const task = await db.$transaction(async tx => {
    await tx.$queryRaw`SELECT id FROM "Order" WHERE id = ${row.orderId}::uuid FOR UPDATE`;
    const refund = await tx.refund.findUniqueOrThrow({ where: { id: row.id } });
    if (['SUCCEEDED', 'CANCELED'].includes(refund.status)) return { terminal: true as const, refund, fresh: false };
    if (refund.provider !== gateway.provider || refund.providerAccountId !== gateway.accountId || !refund.testMode || refund.requestFormat !== gateway.refunds!.format) throw new RefundError('not_configured');
    const fresh = !refund.createStartedAt;
    if (fresh) await tx.refund.update({ where: { id: refund.id }, data: { createStartedAt: new Date(), status: 'PROCESSING' } });
    return { terminal: false as const, refund, fresh };
  });
  if (task.terminal) { await completeJob(db, job); return; }
  let remote: RefundState | null = null;
  if (task.refund.providerRefundId) remote = await gateway.refunds!.get(task.refund.providerRefundId);
  else {
    if (!task.fresh && gateway.refunds!.findByReference) remote = await gateway.refunds!.findByReference(task.refund.id);
    if (!remote) {
      const replay = gateway.refunds!.createReplayWindowMs > 0 && task.refund.createStartedAt && Date.now() - task.refund.createStartedAt.getTime() < gateway.refunds!.createReplayWindowMs;
      if (!task.fresh && !replay) {
        await db.refund.updateMany({ where: { id: task.refund.id, status: { notIn: ['SUCCEEDED', 'CANCELED'] } }, data: { status: 'NEEDS_REVIEW', lastErrorCode: 'REFUND_RECONCILIATION_REQUIRED' } });
        await retryJob(db, job, 'REFUND_RECONCILIATION_REQUIRED', 60000); return;
      }
      remote = await gateway.refunds!.create(task.refund.requestBody as Prisma.InputJsonValue, task.refund.idempotencyKey);
    }
  }
  remote = parseRefund(remote);
  if (remote.refundId !== task.refund.id || (task.refund.providerRefundId && remote.id !== task.refund.providerRefundId)) throw new RefundError('conflict');
  await applyRefund(db, remote, gateway);
  const saved = await db.refund.findUniqueOrThrow({ where: { id: row.id } });
  if (['SUCCEEDED', 'CANCELED'].includes(saved.status)) await completeJob(db, job); else await retryJob(db, job, 'REFUND_PENDING', 30000);
}
export async function retryRefund(db: PrismaClient, actorId: string, id: string) {
  return db.$transaction(async tx => {
    await owner(tx, actorId); const refund = await tx.refund.findUnique({ where: { id } }); if (!refund) throw new RefundError('not_found');
    await tx.$queryRaw`SELECT id FROM "Order" WHERE id = ${refund.orderId}::uuid FOR UPDATE`;
    const current = await tx.refund.findUniqueOrThrow({ where: { id } }); if (['SUCCEEDED', 'CANCELED'].includes(current.status)) throw new RefundError('unavailable');
    const changed = await tx.outbox.updateMany({ where: { topic: 'refund.test', aggregateId: id, OR: [{ status: { in: ['PENDING', 'FAILED'] } }, { status: 'RUNNING', lockedUntil: { lt: new Date() } }] }, data: { status: 'PENDING', availableAt: new Date(), attempts: 0, lockToken: null, lockedUntil: null } });
    if (!changed.count) throw new RefundError('conflict');
    await tx.auditLog.create({ data: { actorId, action: 'refund.reconcile_requested', entityType: 'Refund', entityId: id } });
    return { queued: true };
  });
}
