import type { Prisma } from '@/generated/prisma/client';
export async function scheduleReadyDelivery(tx: Prisma.TransactionClient, itemId: string) {
  const item = await tx.orderItem.findUniqueOrThrow({ where: { id: itemId }, include: { esim: true, order: true, refundItems: { where: { status: 'RESERVED' } } } });
  if (!item.esim || item.refundedAt || item.refundItems.length || ['CANCELED', 'REFUNDED'].includes(item.order.status)) return;
  if (item.order.buyerEmail) {
    await tx.delivery.upsert({ where: { orderItemId_destination: { orderItemId: item.id, destination: 'email' } }, create: { orderItemId: item.id, destination: 'email' }, update: {} });
    await tx.outbox.upsert({ where: { dedupKey: `mail:esim:${item.id}` }, create: { dedupKey: `mail:esim:${item.id}`, topic: 'deliver.esim', aggregateId: item.id }, update: {} });
  }
  await tx.bonusLot.updateMany({ where: { orderItemId: item.id, canceledAt: null }, data: { frozenAt: null } });
  const remaining = await tx.orderItem.count({ where: { orderId: item.orderId, refundedAt: null, OR: [{ esim: null }, { refundItems: { some: { status: 'RESERVED' } } }] } });
  if (!remaining) await tx.order.update({ where: { id: item.orderId }, data: { status: 'DELIVERED' } });
}
