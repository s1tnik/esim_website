import type { PrismaClient, Role, Prisma } from '@/generated/prisma/client';
export const staffRole = (role: Role) => role === 'ADMIN' || role === 'SUPPORT';
const orderSelect = {
  id: true, channel: true, channelAccountId: true, status: true, totalMinor: true, currency: true, createdAt: true, paidAt: true,
  items: { orderBy: { position: 'asc' }, select: { id: true, position: true, planName: true, refundedAt: true,
    esim: { select: { id: true } }, supplierOperation: { select: { status: true, lastErrorCode: true } },
    deliveries: { select: { destination: true, status: true, attempts: true, lastErrorCode: true } } } },
  payments: { select: { status: true, testMode: true, verifiedAt: true } },
} satisfies Prisma.OrderSelect;
export async function staffOrders(db: PrismaClient, role: Role, filter: 'attention' | 'all' = 'attention') {
  if (!staffRole(role)) throw new Error('FORBIDDEN');
  const where: Prisma.OrderWhereInput = filter === 'all' ? {} : { OR: [
    { status: 'NEEDS_REVIEW' },
    { status: { in: ['PAID', 'FULFILLING'] }, paidAt: { lt: new Date(Date.now() - 300_000) } },
    { items: { some: { deliveries: { some: { status: 'FAILED' } } } } },
  ] };
  // The SQL projection itself excludes buyer contacts, supplier IDs, costs and credentials for every staff role.
  const rows = await db.order.findMany({ where, select: orderSelect, orderBy: { createdAt: 'desc' }, take: 100 });
  return rows.map(({ channelAccountId, ...row }) => ({ ...row, simulation: row.channel === 'YANDEX_MARKET' && channelAccountId.startsWith('mock-yandex:'), createdAt: row.createdAt.toISOString(), paidAt: row.paidAt?.toISOString() ?? null,
    items: row.items.map(item => ({ ...item, refundedAt: item.refundedAt?.toISOString() ?? null })),
    payments: row.payments.map(payment => ({ ...payment, verifiedAt: payment.verifiedAt?.toISOString() ?? null })) }));
}
export async function retryStaffJob(db: PrismaClient, actor: { id: string; role: Role }, itemId: string, type: 'mail' | 'reconcile') {
  if (!staffRole(actor.role)) throw new Error('FORBIDDEN');
  return db.$transaction(async tx => {
    await tx.$queryRaw`SELECT id FROM "OrderItem" WHERE id = ${itemId}::uuid FOR UPDATE`;
    const item = await tx.orderItem.findUnique({ where: { id: itemId }, include: { esim: true, order: true, supplierOperation: true, deliveries: true } });
    if (!item || item.refundedAt || ['CANCELED', 'REFUNDED'].includes(item.order.status)) throw new Error('UNAVAILABLE');
    // Reconciliation can only revisit an existing supplier operation. It can never create a new purchase.
    if (type === 'reconcile' && (!item.supplierOperation || item.esim || !item.order.paidAt)) throw new Error('UNAVAILABLE');
    if (type === 'mail' && (!item.esim || !item.deliveries.some(d => d.destination === 'email' && d.status === 'FAILED'))) throw new Error('UNAVAILABLE');
    const topic = type === 'mail' ? 'deliver.esim' : 'fulfill.test';
    const job = await tx.outbox.findFirst({ where: { aggregateId: itemId, topic } });
    if (!job || job.status === 'COMPLETED' || (job.status === 'RUNNING' && job.lockedUntil && job.lockedUntil > new Date())) throw new Error('UNAVAILABLE');
    const queued = await tx.outbox.updateMany({ where: { id: job.id, status: job.status, lockToken: job.lockToken, lockedUntil: job.lockedUntil }, data: { status: 'PENDING', availableAt: new Date(), attempts: 0, lockToken: null, lockedUntil: null, lastErrorCode: null } });
    if (queued.count !== 1) throw new Error('UNAVAILABLE');
    await tx.auditLog.create({ data: { actorId: actor.id, action: `staff.retry_${type}`, entityType: 'OrderItem', entityId: itemId } });
    return { queued: true };
  });
}
