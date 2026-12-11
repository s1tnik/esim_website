import type { PrismaClient, Prisma } from '@/generated/prisma/client';
import { lockLoyalty, restoreItemPoints } from '@/lib/loyalty/ledger';
import { orderAccessWhere, type BuyerAccess } from './access';
import { CheckoutError } from './errors';
export async function releaseOrderPromotions(tx: Prisma.TransactionClient, orderId: string) {
  const order = await tx.order.findUniqueOrThrow({ where: { id: orderId }, include: { items: { select: { id: true } } } });
  if (order.userId) await lockLoyalty(tx, order.userId);
  for (const item of order.items) await restoreItemPoints(tx, item.id);
  await tx.couponUse.updateMany({ where: { orderId, status: 'RESERVED' }, data: { status: 'RELEASED' } });
}
export async function cancelUnstartedOrder(db: PrismaClient, id: string, access?: BuyerAccess, onlyExpired = false) {
  return db.$transaction(async tx => {
    await tx.$queryRaw`SELECT id FROM "Order" WHERE id = ${id}::uuid FOR UPDATE`;
    const order = await tx.order.findFirst({ where: { id, channel: 'WEBSITE', ...(access ? orderAccessWhere(access) : {}) }, include: { payments: { select: { id: true } } } });
    if (!order) throw new CheckoutError('not_found');
    if (order.status === 'CANCELED') return { canceled: true };
    if (order.status !== 'PENDING_PAYMENT' || order.payments.length || (onlyExpired && order.expiresAt > new Date())) return { canceled: false };
    await releaseOrderPromotions(tx, id);
    await tx.order.update({ where: { id }, data: { status: 'CANCELED' } });
    return { canceled: true };
  });
}
export async function expireUnstartedOrders(db: PrismaClient) {
  const rows = await db.order.findMany({ where: { channel: 'WEBSITE', status: 'PENDING_PAYMENT', expiresAt: { lte: new Date() }, payments: { none: {} } }, select: { id: true }, take: 20, orderBy: { expiresAt: 'asc' } });
  for (const row of rows) await cancelUnstartedOrder(db, row.id, undefined, true);
}
