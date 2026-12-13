import { z } from 'zod';
import type { PrismaClient, Role, Prisma } from '@/generated/prisma/client';
export const staffRole = (role: Role) => role === 'ADMIN' || role === 'SUPPORT';
const orderSelect = {
  id: true, externalOrderId: true, channel: true, channelAccountId: true, status: true, totalMinor: true, currency: true,
  createdAt: true, paidAt: true, updatedAt: true, buyerEmailVerifiedAt: true,
  items: { orderBy: { position: 'asc' }, select: { id: true, position: true, planName: true, refundedAt: true,
    esim: { select: { id: true } }, supplier: true, supplierOperation: { select: { status: true, lastErrorCode: true, createdAt: true, testMode: true } },
    refundItems: { where: { status: 'RESERVED' }, select: { id: true }, take: 1 },
    deliveries: { select: { destination: true, status: true, attempts: true, lastErrorCode: true, updatedAt: true } } } },
  payments: { select: { status: true, testMode: true, verifiedAt: true }, orderBy: { createdAt: 'desc' } },
} satisfies Prisma.OrderSelect;

function staffOrderDto(row: Prisma.OrderGetPayload<{ select: typeof orderSelect }>, role: Role, now: Date) {
  const { channelAccountId, buyerEmailVerifiedAt, ...order } = row;
  const simulation = row.channel === 'YANDEX_MARKET' && channelAccountId.startsWith('mock-yandex:');
  const inactive = ['CANCELED', 'REFUNDED'].includes(order.status);
  const productionPayment = row.payments.some(p => ['SUCCEEDED', 'REFUNDED'].includes(p.status) && p.verifiedAt && !p.testMode);
  const pendingDuration = row.paidAt && now.getTime() - row.paidAt.getTime();
  return {
    ...order, simulation, number: row.externalOrderId ?? row.id.slice(0, 8),
    createdAt: row.createdAt.toISOString(), paidAt: row.paidAt?.toISOString() ?? null, updatedAt: row.updatedAt.toISOString(),
    items: row.items.map(({ supplier, refundItems, supplierOperation, ...item }) => {
      const active = !inactive && !item.refundedAt && !refundItems.length;
      const email = item.deliveries.find(delivery => delivery.destination === 'email');
      const procurementIssue = supplierOperation?.status === 'UNKNOWN' ? 'Проверяем выдачу у поставщика'
        : supplierOperation?.status === 'FAILED' ? 'Ошибка закупки'
        : order.status === 'NEEDS_REVIEW' ? 'Выдача требует проверки'
        : row.channel === 'WEBSITE' && pendingDuration !== null && pendingDuration >= 300_000 ? 'eSIM не готова через 5 минут после оплаты'
        : null;
      const attention = [];
      if (active && !item.esim && procurementIssue) {
        attention.push({ kind: 'procurement', reason: procurementIssue,
          since: (row.paidAt ?? supplierOperation?.createdAt ?? row.updatedAt).toISOString() });
      }
      if (active && email?.status === 'FAILED') {
        attention.push({ kind: 'mail', reason: 'Ошибка отправки письма', since: email.updatedAt.toISOString() });
      }
      const manual = role === 'ADMIN' && active && !item.esim && row.channel === 'WEBSITE' &&
        Boolean(row.paidAt && buyerEmailVerifiedAt && productionPayment && supplier === 'tsim') &&
        (!supplierOperation || supplierOperation.testMode === false);
      return {
        ...item, refundedAt: item.refundedAt?.toISOString() ?? null,
        supplierOperation: supplierOperation ? { status: supplierOperation.status, lastErrorCode: supplierOperation.lastErrorCode } : null,
        deliveries: item.deliveries.map(delivery => ({ ...delivery, updatedAt: delivery.updatedAt.toISOString() })),
        refundPending: refundItems.length > 0, attention,
        actions: {
          reconcile: active && !item.esim && Boolean(row.paidAt && supplierOperation) && (productionPayment ? manual : true),
          manual, readOnly: productionPayment,
          mail: active && Boolean(item.esim && buyerEmailVerifiedAt && email && ['FAILED', 'SENT', 'CONFIRMED'].includes(email.status)),
        },
      };
    }),
    payments: row.payments.map(payment => ({ ...payment, verifiedAt: payment.verifiedAt?.toISOString() ?? null })),
  };
}
export type StaffOrder = ReturnType<typeof staffOrderDto>;

export async function staffOrders(db: PrismaClient, role: Role, filter: 'attention' | 'all' = 'attention', query = '') {
  if (!staffRole(role)) throw new Error('FORBIDDEN');
  const now = new Date();
  const search = query.trim().replace(/^(?:№|#)\s*/, '').slice(0, 320);
  let where: Prisma.OrderWhereInput = {};
  if (search) {
    if (search.includes('@')) {
      if (role !== 'ADMIN') return [];
      where = { buyerEmail: { equals: search, mode: 'insensitive' } };
    } else {
      const match: Prisma.OrderWhereInput[] = [{ externalOrderId: { equals: search, mode: 'insensitive' } }];
      if (z.uuid().safeParse(search).success) match.push({ id: search });
      if (/^[0-9a-f]{8}$/i.test(search)) {
        const ids = await db.$queryRaw<{ id: string }[]>`SELECT id FROM "Order" WHERE left(id::text, 8) = ${search.toLowerCase()} LIMIT 100`;
        match.push({ id: { in: ids.map(row => row.id) } });
      }
      where = { OR: match };
    }
  } else if (filter === 'attention') {
    const unfinished: Prisma.OrderItemWhereInput = { esim: null, refundedAt: null, refundItems: { none: { status: 'RESERVED' } } };
    where = { status: { notIn: ['CANCELED', 'REFUNDED'] }, OR: [
      { status: 'NEEDS_REVIEW', items: { some: unfinished } },
      { channel: 'WEBSITE', paidAt: { lte: new Date(now.getTime() - 300_000) }, items: { some: unfinished } },
      { items: { some: { ...unfinished, supplierOperation: { status: { in: ['UNKNOWN', 'FAILED'] } } } } },
      { items: { some: { refundedAt: null, refundItems: { none: { status: 'RESERVED' } }, deliveries: { some: { destination: 'email', status: 'FAILED' } } } } },
    ] };
  }
  const rows = await db.order.findMany({ where, select: orderSelect, orderBy: { createdAt: 'desc' }, take: 100 });
  return rows.map(row => staffOrderDto(row, role, now));
}

export async function staffOrder(db: PrismaClient, role: Role, id: string) {
  if (!staffRole(role)) throw new Error('FORBIDDEN');
  const row = await db.order.findUnique({ where: { id }, select: orderSelect });
  return row && staffOrderDto(row, role, new Date());
}

export async function retryStaffJob(db: PrismaClient, actor: { id: string; role: Role }, itemId: string, type: 'mail' | 'reconcile') {
  if (!staffRole(actor.role)) throw new Error('FORBIDDEN');
  return db.$transaction(async tx => {
    await tx.$queryRaw`SELECT id FROM "OrderItem" WHERE id = ${itemId}::uuid FOR UPDATE`;
    const item = await tx.orderItem.findUnique({ where: { id: itemId }, include: { esim: true, order: true, supplierOperation: true, deliveries: true, refundItems: { where: { status: 'RESERVED' }, take: 1 } } });
    if (!item || item.refundedAt || item.refundItems.length || ['CANCELED', 'REFUNDED'].includes(item.order.status)) throw new Error('UNAVAILABLE');
    // Reconciliation can only revisit an existing supplier operation. It can never create a new purchase.
    if (type === 'reconcile' && (!item.supplierOperation || item.supplierOperation.testMode === false || item.esim || !item.order.paidAt)) throw new Error('UNAVAILABLE');
    const email = item.deliveries.find(d => d.destination === 'email');
    if (type === 'mail' && (!item.esim || !item.order.buyerEmail || !item.order.buyerEmailVerifiedAt ||
      !email || !['FAILED', 'SENT', 'CONFIRMED'].includes(email.status))) throw new Error('UNAVAILABLE');
    const topic = type === 'mail' ? 'deliver.esim' : 'fulfill.test';
    const job = await tx.outbox.findFirst({ where: { aggregateId: itemId, topic } });
    if (!job || (type === 'reconcile' && job.status === 'COMPLETED') || (job.status === 'RUNNING' && job.lockedUntil && job.lockedUntil > new Date())) throw new Error('UNAVAILABLE');
    const queued = await tx.outbox.updateMany({ where: { id: job.id, status: job.status, lockToken: job.lockToken, lockedUntil: job.lockedUntil }, data: { status: 'PENDING', availableAt: new Date(), attempts: 0, completedAt: null, lockToken: null, lockedUntil: null, lastErrorCode: null } });
    if (queued.count !== 1) throw new Error('UNAVAILABLE');
    if (type === 'mail' && email) {
      await tx.delivery.update({ where: { id: email.id }, data: {
        status: 'PENDING', sentAt: null, confirmedAt: null, externalReceiptId: null, lastErrorCode: null,
      } });
    }
    await tx.auditLog.create({ data: { actorId: actor.id, action: `staff.retry_${type}`, entityType: 'OrderItem', entityId: itemId } });
    return { queued: true };
  });
}
