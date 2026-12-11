import type { PrismaClient, Prisma } from '@/generated/prisma/client';
import { MockSupplier } from '@/lib/fulfillment/supplier';
import { credentialContext, type CredentialVault } from '@/lib/fulfillment/credentials';
import { claimJob, completeJob, retryJob } from '@/lib/fulfillment/queue';
import { mockMarketSnapshot, requireMarketSimulation } from './simulation';
import { digitalPayloadHash, type MarketMockGateway } from './mock-gateway';
import { prepareYandexDigitalGoods } from './yandex-digital';
const destination = 'yandex-mock';
async function finish(tx: Prisma.TransactionClient, id: string, token: string | null) {
  await tx.outbox.updateMany({ where: { id, status: 'RUNNING', lockToken: token }, data: { status: 'COMPLETED', completedAt: new Date(), lockToken: null, lockedUntil: null, lastErrorCode: null } });
}
export async function provisionMockMarketUnit(db: PrismaClient, vault: CredentialVault, onlyItemId?: string) {
  requireMarketSimulation();
  const job = await claimJob(db, 'marketplace.provision.mock', onlyItemId); if (!job) return false;
  try {
    await db.$transaction(async tx => {
      const ref = await tx.orderItem.findUnique({ where: { id: job.aggregateId }, select: { orderId: true } }); if (!ref) { await finish(tx, job.id, job.lockToken); return; }
      await tx.$queryRaw`SELECT id FROM "Order" WHERE id = ${ref.orderId}::uuid FOR UPDATE`;
      await tx.$queryRaw`SELECT id FROM "OrderItem" WHERE id = ${job.aggregateId}::uuid FOR UPDATE`;
      const item = await tx.orderItem.findUniqueOrThrow({ where: { id: job.aggregateId }, include: { order: true, esim: true, supplierOperation: true, refundItems: { where: { status: 'RESERVED' } } } });
      const snapshot = mockMarketSnapshot(item.order);
      if (['CANCELED', 'REFUNDED', 'DELIVERED'].includes(item.order.status) || item.refundedAt) { await finish(tx, job.id, job.lockToken); return; }
      if (!item.order.paidAt || item.order.userId || item.order.buyerEmail || item.supplier !== 'mock' || item.refundItems.length || !['PAID', 'FULFILLING', 'NEEDS_REVIEW'].includes(item.order.status)) throw new Error('INVALID_SIMULATION_ORDER');
      const line = snapshot.input.items.find(line => line.id === item.externalItemId);
      if (!line || item.unitIndex >= line.quantity) throw new Error('INVALID_SIMULATION_UNIT');
      if (item.order.expiresAt <= new Date() && !item.esim) {
        await tx.order.update({ where: { id: item.orderId }, data: { status: 'NEEDS_REVIEW' } });
        await tx.outbox.updateMany({ where: { id: job.id, lockToken: job.lockToken }, data: { status: 'FAILED', lockToken: null, lockedUntil: null, lastErrorCode: 'MARKET_DEADLINE_EXCEEDED' } }); return;
      }
      const supplier = new MockSupplier(), topupId = `mock-${item.id}`;
      if (item.supplierOperation && (item.supplierOperation.supplier !== 'mock' || item.supplierOperation.supplierAccountId !== supplier.accountId || item.supplierOperation.supplierOrderId !== topupId)) throw new Error('WRONG_SIMULATOR_OPERATION');
      if (!item.esim) {
        const profile = await supplier.profile(topupId), encrypted = vault.encrypt(profile.credentials, credentialContext(item.id, supplier.supplier, supplier.accountId));
        await tx.esim.create({ data: { orderItemId: item.id, supplier: supplier.supplier, supplierAccountId: supplier.accountId, deviceId: profile.deviceId, credentialsEncrypted: encrypted.bytes, encryptionKeyVersion: encrypted.version } });
        await tx.supplierOperation.upsert({ where: { orderItemId: item.id }, create: { orderItemId: item.id, testMode: true, supplier: supplier.supplier, supplierAccountId: supplier.accountId, supplierOrderId: topupId, status: 'SUCCEEDED', attempts: 1 }, update: { status: 'SUCCEEDED' } });
      } else if (item.esim.supplier !== 'mock' || item.esim.supplierAccountId !== supplier.accountId) throw new Error('WRONG_SIMULATOR_PROFILE');
      await tx.delivery.upsert({ where: { orderItemId_destination: { orderItemId: item.id, destination } }, create: { orderItemId: item.id, destination }, update: {} });
      await tx.order.update({ where: { id: item.orderId }, data: { status: 'FULFILLING' } });
      if (!await tx.orderItem.count({ where: { orderId: item.orderId, esim: null } })) await tx.outbox.upsert({ where: { dedupKey: `marketplace:mock:delivery:${item.orderId}` }, create: { topic: 'marketplace.deliver.mock', aggregateId: item.orderId, dedupKey: `marketplace:mock:delivery:${item.orderId}` }, update: {} });
      await finish(tx, job.id, job.lockToken);
    });
  } catch { await retryJob(db, job, 'MARKET_MOCK_PROVISION_FAILED'); }
  return true;
}
export async function deliverMockMarketOrder(db: PrismaClient, vault: CredentialVault, gateway: MarketMockGateway, onlyOrderId?: string) {
  requireMarketSimulation(); if (gateway.provider !== 'local-yandex-simulator') throw new Error('WRONG_MARKET_GATEWAY');
  const job = await claimJob(db, 'marketplace.deliver.mock', onlyOrderId); if (!job) return false;
  try {
    const order = await db.order.findUniqueOrThrow({ where: { id: job.aggregateId }, include: { items: { orderBy: { position: 'asc' }, include: { esim: true, refundItems: { where: { status: 'RESERVED' } } } } } });
    const snapshot = mockMarketSnapshot(order);
    if (['CANCELED', 'REFUNDED', 'DELIVERED'].includes(order.status)) { await completeJob(db, job); return true; }
    if (!order.paidAt || order.userId || order.buyerEmail || order.items.some(item => item.refundedAt || item.refundItems.length || !item.esim || item.esim.supplier !== 'mock' || item.esim.supplierAccountId !== 'local-simulator')) throw new Error('INVALID_SIMULATION_DELIVERY');
    const body = prepareYandexDigitalGoods(snapshot.input.items.map(line => {
      const units = order.items.filter(item => item.externalItemId === line.id).sort((a, b) => a.unitIndex - b.unitIndex);
      if (units.length !== line.quantity || units.some((item, index) => item.unitIndex !== index)) throw new Error('INVALID_UNIT_COUNT');
      return { id: Number(line.id), quantity: line.quantity, codes: units.map(item => {
        const profile = vault.decrypt(item.esim!.credentialsEncrypted, item.esim!.encryptionKeyVersion, credentialContext(item.id, 'mock', 'local-simulator'));
        if (profile.mode !== 'mock') throw new Error('REAL_PROFILE_NOT_ALLOWED'); return profile.lpa;
      }), instruction: 'Тестовый профиль LETO. Не устанавливать: связь не предоставляется.', activateTill: snapshot.input.activateTill };
    }));
    const hash = digitalPayloadHash(body);
    // Lost responses reconcile the same order/profile set first. The durable simulator refuses a changed body.
    let receipt = await gateway.find(order.channelAccountId, order.externalOrderId!);
    if (!receipt) {
      if (order.expiresAt <= new Date()) throw new Error('MARKET_DEADLINE_EXCEEDED');
      receipt = await gateway.submit(order.channelAccountId, order.externalOrderId!, body);
    }
    if (receipt.hash !== hash) throw new Error('MOCK_DELIVERY_HASH_MISMATCH');
    await db.$transaction(async tx => {
      await tx.$queryRaw`SELECT id FROM "Order" WHERE id = ${order.id}::uuid FOR UPDATE`;
      const current = await tx.order.findUniqueOrThrow({ where: { id: order.id } }); mockMarketSnapshot(current);
      if (['CANCELED', 'REFUNDED'].includes(current.status)) throw new Error('ORDER_CANCELED_DURING_DELIVERY');
      const lease = await tx.outbox.findFirst({ where: { id: job.id, status: 'RUNNING', lockToken: job.lockToken } }); if (!lease) return;
      const now = new Date();
      await tx.delivery.updateMany({ where: { destination, orderItem: { orderId: order.id }, status: { not: 'CONFIRMED' } }, data: { status: receipt.delivered ? 'CONFIRMED' : 'SENT', externalReceiptId: receipt.id, sentAt: now, ...(receipt.delivered ? { confirmedAt: now } : {}), attempts: { increment: 1 }, lastErrorCode: null } });
      if (receipt.delivered) {
        await tx.order.update({ where: { id: order.id }, data: { status: 'DELIVERED' } });
        await tx.auditLog.create({ data: { action: 'marketplace.mock_delivery_confirmed', entityType: 'Order', entityId: order.id } });
        await finish(tx, job.id, job.lockToken);
      }
    });
    if (!receipt.delivered) await retryJob(db, job, 'MOCK_DELIVERY_AWAITING_CONFIRMATION', 30000);
  } catch {
    await db.order.updateMany({ where: { id: job.aggregateId, status: { in: ['PAID', 'FULFILLING'] } }, data: { status: 'NEEDS_REVIEW' } });
    await retryJob(db, job, 'MARKET_MOCK_DELIVERY_UNCERTAIN', 30000);
  }
  return true;
}
