import type { Prisma, PrismaClient } from '@/generated/prisma/client';
import { credentialContext, type CredentialVault } from '@/lib/fulfillment/credentials';
import { scheduleReadyDelivery } from '@/lib/fulfillment/delivery';
import type { FulfillmentSupplier } from '@/lib/fulfillment/supplier';

const selection = {
  id: true, orderId: true, supplier: true, supplierPlanId: true, refundedAt: true,
  refundItems: { where: { status: 'RESERVED' }, select: { id: true }, take: 1 },
  esim: { select: { id: true } },
  supplierOperation: { select: { id: true, supplier: true, supplierAccountId: true, supplierOrderId: true, testMode: true } },
  order: { select: { status: true, channel: true, paidAt: true, buyerEmail: true, buyerEmailVerifiedAt: true,
    totalMinor: true, currency: true, payments: { where: { status: { in: ['SUCCEEDED', 'REFUNDED'] },
      testMode: false, verifiedAt: { not: null }, providerPaymentId: { not: null } },
      select: { amountMinor: true, currency: true } } } },
} satisfies Prisma.OrderItemSelect;
type Reader = Pick<FulfillmentSupplier, 'accountId' | 'profile' | 'reconcile'>;
type Item = Prisma.OrderItemGetPayload<{ select: typeof selection }>;

function eligible(item: Item | null, requestedTopup?: string): item is Item {
  if (!item || item.esim || item.refundedAt || item.refundItems.length || item.supplier !== 'tsim') return false;
  const { order, supplierOperation: operation } = item;
  return order.channel === 'WEBSITE' && Boolean(order.paidAt && order.buyerEmail && order.buyerEmailVerifiedAt)
    && ['PAID', 'FULFILLING', 'NEEDS_REVIEW', 'DELIVERED'].includes(order.status)
    && order.payments.some(p => p.amountMinor === order.totalMinor && p.currency === order.currency)
    && (operation ? operation.supplier === 'tsim' && operation.testMode === false : Boolean(requestedTopup))
    && (!requestedTopup || !operation?.supplierOrderId || operation.supplierOrderId === requestedTopup);
}

export async function bindStaffProfile(
  db: PrismaClient, actorId: string, itemId: string, requestedTopup: string | undefined,
  getReader: (accountId?: string) => Reader, vault: CredentialVault,
) {
  if ((await db.user.findUnique({ where: { id: actorId }, select: { role: true } }))?.role !== 'ADMIN') throw new Error('FORBIDDEN');
  const item = await db.orderItem.findUnique({ where: { id: itemId }, select: selection });
  if (!eligible(item, requestedTopup)) throw new Error('UNAVAILABLE');
  const operation = item.supplierOperation;
  const reader = getReader(operation?.supplierAccountId);
  if (operation && reader.accountId !== operation.supplierAccountId) throw new Error('UNAVAILABLE');
  const topup = requestedTopup ?? operation?.supplierOrderId ?? (await reader.reconcile(item.id, item.supplierPlanId))?.topupId;
  if (!topup || topup.length > 128) return { bound: false };
  const profile = await reader.profile(topup, item.supplierPlanId);
  if (!profile) return { bound: false };
  if (profile.topupId !== topup || !/^[^\s\x00-\x1f\x7f]{1,128}$/.test(profile.deviceId) ||
    profile.credentials.mode !== 'tsim-production' || (profile.orderReference && profile.orderReference !== item.id)) {
    throw new Error('UNAVAILABLE');
  }
  const encrypted = vault.encrypt(profile.credentials, credentialContext(item.id, 'tsim', reader.accountId));

  return db.$transaction(async tx => {
    if ((await tx.user.findUnique({ where: { id: actorId }, select: { role: true } }))?.role !== 'ADMIN') throw new Error('FORBIDDEN');
    await tx.$queryRaw`SELECT id FROM "Order" WHERE id = ${item.orderId}::uuid FOR UPDATE`;
    await tx.$queryRaw`SELECT id FROM "OrderItem" WHERE id = ${item.id}::uuid FOR UPDATE`;
    const current = await tx.orderItem.findUnique({ where: { id: item.id }, select: selection });
    if (!eligible(current, requestedTopup) || current.supplierPlanId !== item.supplierPlanId ||
      current.supplierOperation?.id !== operation?.id ||
      (current.supplierOperation?.supplierOrderId && current.supplierOperation.supplierOrderId !== topup)) {
      throw new Error('UNAVAILABLE');
    }

    // Serialize manual and automatic recovery across positions, including multiple TSim accounts.
    await tx.$queryRaw`SELECT 1::int AS locked FROM pg_advisory_xact_lock(hashtextextended(${`tsim-profile:${profile.deviceId}`}, 0))`;
    if (await tx.esim.findFirst({ where: { supplier: 'tsim', deviceId: profile.deviceId }, select: { id: true } })) {
      throw new Error('DUPLICATE_PROFILE');
    }
    const jobs = await tx.$queryRaw<{ status: string; lockedUntil: Date | null }[]>`
      SELECT status::text, "lockedUntil" FROM "Outbox" WHERE "aggregateId" = ${item.id}::uuid AND topic = 'fulfill.test' FOR UPDATE`;
    if (jobs.some(job => job.status === 'RUNNING' && job.lockedUntil && job.lockedUntil > new Date())) throw new Error('UNAVAILABLE');

    await tx.supplierOperation.upsert({
      where: { orderItemId: item.id },
      create: { orderItemId: item.id, supplier: 'tsim', supplierAccountId: reader.accountId,
        supplierOrderId: topup, testMode: false, status: 'SUCCEEDED' },
      update: { supplierOrderId: topup, status: 'SUCCEEDED', lastErrorCode: null },
    });
    await tx.esim.create({ data: { orderItemId: item.id, supplier: 'tsim', supplierAccountId: reader.accountId,
      deviceId: profile.deviceId, credentialsEncrypted: encrypted.bytes, encryptionKeyVersion: encrypted.version } });
    await scheduleReadyDelivery(tx, item.id);
    await tx.outbox.updateMany({ where: { aggregateId: item.id, topic: 'fulfill.test', status: { not: 'COMPLETED' } },
      data: { status: 'COMPLETED', completedAt: new Date(), lockedUntil: null, lockToken: null, lastErrorCode: null } });
    await tx.auditLog.create({ data: { actorId, action: requestedTopup ? 'staff.bind_profile' : 'staff.reconcile_profile',
      entityType: 'OrderItem', entityId: item.id } });
    return { bound: true };
  });
}
