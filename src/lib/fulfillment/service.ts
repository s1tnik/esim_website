import { scheduleReadyDelivery } from './delivery';
import type { PrismaClient, Outbox } from '@/generated/prisma/client';
import type { FulfillmentSupplier } from './supplier';
import { CredentialVault, credentialContext } from './credentials';
import { claimJob, completeJob, retryJob } from './queue';

async function attention(db: PrismaClient, itemId: string, code: string) {
  const item = await db.orderItem.findUnique({ where: { id: itemId }, select: { orderId: true } });
  if (!item) return;
  await db.$transaction(async tx => {
    const changed = await tx.order.updateMany({ where: { id: item.orderId, status: { in: ['PAID', 'FULFILLING'] } }, data: { status: 'NEEDS_REVIEW' } });
    await tx.bonusLot.updateMany({ where: { orderItemId: itemId, canceledAt: null, frozenAt: null }, data: { frozenAt: new Date() } });
    if (changed.count) await tx.auditLog.create({ data: { action: `fulfillment.${code.toLowerCase()}`, entityType: 'Order', entityId: item.orderId } });
  });
}
export async function processFulfillment(db: PrismaClient, supplier: FulfillmentSupplier, vault: CredentialVault, onlyItemId?: string) {
  // This processor currently verifies test payments only. Production profiles may be read
  // with the adapter, but simulated payments must never trigger actual procurement.
  if (supplier.purchaseEnvironment === 'production') throw new Error('PRODUCTION_PAYMENT_PIPELINE_NOT_READY');
  const job = await claimJob(db, 'fulfill.test', onlyItemId);
  if (!job) return false;
  try { await fulfill(db, job, supplier, vault); }
  catch { await retryJob(db, job, 'FULFILLMENT_FAILED'); if (job.attempts >= 10) await attention(db, job.aggregateId, 'FAILED'); }
  return true;
}
async function fulfill(db: PrismaClient, job: Outbox, supplier: FulfillmentSupplier, vault: CredentialVault) {
  const task = await db.$transaction(async tx => {
    const reference = await tx.orderItem.findUnique({ where: { id: job.aggregateId }, select: { orderId: true } });
    if (!reference) return { skip: true as const };
    await tx.$queryRaw`SELECT id FROM "Order" WHERE id = ${reference.orderId}::uuid FOR UPDATE`;
    await tx.$queryRaw`SELECT id FROM "OrderItem" WHERE id = ${job.aggregateId}::uuid FOR UPDATE`;
    const item = await tx.orderItem.findUnique({ where: { id: job.aggregateId }, include: { esim: true, refundItems: { where: { status: 'RESERVED' } }, supplierOperation: true, order: { include: { payments: true } } } });
    if (!item) return { skip: true as const };
    if (item.refundedAt || ['CANCELED', 'REFUNDED'].includes(item.order.status)) return { skip: true as const };
    if (item.refundItems.length) return { held: true as const, skip: false as const };
    if (item.esim) { await scheduleReadyDelivery(tx, item.id); return { skip: true as const }; }
    const payment = item.order.payments.find(p => p.status === 'SUCCEEDED' && p.verifiedAt && p.testMode && p.providerPaymentId && p.amountMinor === item.order.totalMinor && p.currency === item.order.currency);
    if (!payment || !item.order.paidAt || item.order.channel !== 'WEBSITE' || !item.order.buyerEmailVerifiedAt || !['PAID', 'FULFILLING', 'NEEDS_REVIEW'].includes(item.order.status)) throw new Error('PAYMENT_NOT_VERIFIED');
    if (supplier.supplier !== 'mock' && item.supplier !== supplier.supplier) throw new Error('WRONG_SUPPLIER');
    let op = item.supplierOperation;
    const purchase = !op;
    if (!op) op = await tx.supplierOperation.create({ data: { orderItemId: item.id, testMode: true, supplier: supplier.supplier, supplierAccountId: supplier.accountId, status: 'IN_PROGRESS', attempts: 1 } });
    if (op.supplier !== supplier.supplier || op.supplierAccountId !== supplier.accountId) throw new Error('WRONG_SUPPLIER_ACCOUNT');
    await tx.order.updateMany({ where: { id: item.orderId, status: 'PAID' }, data: { status: 'FULFILLING' } });
    return { skip: false as const, item, op, purchase };
  });
  if (task.skip) { await completeJob(db, job); return; }
  if ('held' in task) { await retryJob(db, job, 'REFUND_PENDING', 60000); return; }
  let topupId = task.op.supplierOrderId;
  if (!topupId) {
    try {
      if (task.purchase) topupId = (await supplier.subscribe(task.item.id, task.item.supplierPlanId)).topupId;
      else {
        // An existing attempt may already have charged the supplier. Reconcile only; never subscribe again.
        await db.supplierOperation.updateMany({ where: { id: task.op.id, status: { not: 'SUCCEEDED' } }, data: { status: 'UNKNOWN', lastErrorCode: 'RECONCILING' } });
        topupId = (await supplier.reconcile(task.item.id, task.item.supplierPlanId))?.topupId ?? null;
      }
      if (!topupId) throw new Error('OUTCOME_UNKNOWN');
      const saved = await db.supplierOperation.updateMany({ where: { id: task.op.id, OR: [{ supplierOrderId: null }, { supplierOrderId: topupId }] }, data: { supplierOrderId: topupId, lastErrorCode: null } });
      if (saved.count !== 1) throw new Error('SUPPLIER_REFERENCE_CONFLICT');
    } catch {
      await db.supplierOperation.updateMany({ where: { id: task.op.id, status: { not: 'SUCCEEDED' } }, data: { status: 'UNKNOWN', lastErrorCode: 'OUTCOME_UNKNOWN' } });
      await attention(db, task.item.id, 'OUTCOME_UNKNOWN');
      await retryJob(db, job, 'OUTCOME_UNKNOWN', 60_000); return;
    }
  }
  const profile = await supplier.profile(topupId, task.item.supplierPlanId);
  if (!profile) {
    if (task.item.order.paidAt!.getTime() < Date.now() - 5 * 60_000) await attention(db, task.item.id, 'DELAYED');
    await retryJob(db, job, 'PROFILE_PENDING'); return;
  }
  if (profile.topupId !== topupId) throw new Error('WRONG_SUPPLIER_PROFILE');
  const encrypted = vault.encrypt(profile.credentials, credentialContext(task.item.id, supplier.supplier, supplier.accountId));
  await db.$transaction(async tx => {
    await tx.$queryRaw`SELECT id FROM "Order" WHERE id = ${task.item.orderId}::uuid FOR UPDATE`;
    await tx.$queryRaw`SELECT id FROM "OrderItem" WHERE id = ${task.item.id}::uuid FOR UPDATE`;
    const current = await tx.orderItem.findUniqueOrThrow({ where: { id: task.item.id }, include: { esim: true, order: true, refundItems: { where: { status: 'RESERVED' } } } });
    if (!current.esim) await tx.esim.create({ data: { orderItemId: current.id, supplier: supplier.supplier, supplierAccountId: supplier.accountId, deviceId: profile.deviceId, credentialsEncrypted: encrypted.bytes, encryptionKeyVersion: encrypted.version } });
    await tx.supplierOperation.update({ where: { id: task.op.id }, data: { status: 'SUCCEEDED', lastErrorCode: null } });
    await scheduleReadyDelivery(tx, current.id);
    if (current.refundItems.length && !current.refundedAt) {
      await tx.outbox.updateMany({ where: { id: job.id, lockToken: job.lockToken }, data: { status: 'PENDING', availableAt: new Date(Date.now() + 60000), lockToken: null, lockedUntil: null, lastErrorCode: 'REFUND_PENDING' } });
      return;
    }
    await tx.outbox.updateMany({ where: { id: job.id, lockToken: job.lockToken }, data: { status: 'COMPLETED', completedAt: new Date(), lockToken: null, lockedUntil: null, lastErrorCode: null } });
  });
}
