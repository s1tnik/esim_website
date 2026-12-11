import type { PrismaClient, Prisma } from '@/generated/prisma/client';
import { orderAccessWhere, type BuyerAccess } from '@/lib/checkout/access';
import { submissionWindow, ClaimError } from './service';
const baseSelect = {
  id: true, orderId: true, orderItemId: true, status: true, category: true, source: true, revision: true, firstContactAt: true, submitBefore: true, reviewBefore: true, timeZone: true, cashMinor: true, currency: true, decidedAt: true, completedAt: true,
  orderItem: { select: { planName: true, position: true } }, refund: { select: { status: true } },
} satisfies Prisma.RefundClaimSelect;
function selection(viewer: 'owner' | 'support' | 'buyer') {
  return { ...baseSelect, reason: viewer !== 'support', publicDecision: viewer !== 'support', events: { orderBy: { revision: 'asc' as const }, select: { id: true, type: true, revision: true, createdAt: true, actorRole: true, note: viewer === 'owner', publicMessage: viewer !== 'support', refundId: viewer === 'owner' } } };
}
function serialize<T extends { firstContactAt: Date; submitBefore: Date; reviewBefore: Date; decidedAt: Date | null; completedAt: Date | null; status: string; source: string; reason?: string; events: { createdAt: Date }[] }>(row: T, viewer: 'owner' | 'support' | 'buyer', now: Date) {
  const { reason, events, ...rest } = row;
  return { ...rest, reason: viewer === 'buyer' && row.source !== 'BUYER' ? null : reason, firstContactAt: row.firstContactAt.toISOString(), submitBefore: row.submitBefore.toISOString(), reviewBefore: row.reviewBefore.toISOString(), decidedAt: row.decidedAt?.toISOString() ?? null, completedAt: row.completedAt?.toISOString() ?? null, overdue: ['OPEN','IN_REVIEW'].includes(row.status) && now >= row.reviewBefore, events: (events as T['events']).map((event: T['events'][number]) => { const { createdAt, ...fields } = event; return { ...fields, createdAt: createdAt.toISOString() }; }) };
}
export async function buyerRefundClaims(db: PrismaClient, access: BuyerAccess, orderId: string, now = new Date()) {
  const order = await db.order.findFirst({ where: { id: orderId, ...orderAccessWhere(access) }, select: { id: true, channel: true, paidAt: true, refundTimeZone: true, totalMinor: true, currency: true, payments: { select: { status: true, verifiedAt: true, providerPaymentId: true, amountMinor: true, currency: true } }, items: { orderBy: { position: 'asc' }, select: { id: true, planName: true, refundedAt: true, cashPaidMinor: true, unitPriceMinor: true, refundClaim: { select: { id: true } }, refundItems: { where: { status: 'RESERVED' }, select: { id: true } } } } } });
  if (!order) throw new ClaimError('not_found');
  const paid = order.paidAt && order.payments.some(p => ['SUCCEEDED','REFUNDED'].includes(p.status) && p.verifiedAt && p.providerPaymentId && p.amountMinor === order.totalMinor && p.currency === order.currency);
  const window = submissionWindow(order.paidAt, order.refundTimeZone, now), available = Boolean(paid && order.channel === 'WEBSITE' && window?.open);
  const claims = await db.refundClaim.findMany({ where: { orderId }, orderBy: { createdAt: 'asc' }, select: selection('buyer') });
  return { orderId, currency: order.currency, timeZone: window?.timeZone ?? null, submitBefore: window?.submitBefore.toISOString() ?? null,
    unavailable: order.channel !== 'WEBSITE' ? 'Для заказа маркетплейса обратитесь через площадку.' : !paid ? 'Заявка доступна после подтверждения оплаты.' : !window ? 'Часовой пояс магазина ещё не настроен.' : !window.open ? 'Срок подачи новой заявки завершён. Поданные вовремя заявки остаются в работе.' : null,
    items: order.items.map(item => ({ id: item.id, name: item.planName, cashMinor: item.cashPaidMinor ?? item.unitPriceMinor, canCreate: available && !item.refundedAt && !item.refundClaim && !item.refundItems.length })), claims: claims.map(row => serialize(row, 'buyer', now)) };
}
export async function staffRefundClaims(db: PrismaClient, actorId: string, all = false, now = new Date()) {
  const user = await db.user.findUnique({ where: { id: actorId }, select: { role: true } }); if (!user || !['ADMIN','SUPPORT'].includes(user.role)) throw new ClaimError('forbidden');
  const viewer = user.role === 'ADMIN' ? 'owner' : 'support';
  const claims = await db.refundClaim.findMany({ where: all ? {} : { status: { in: ['OPEN','IN_REVIEW','APPROVED'] } }, orderBy: [{ reviewBefore: 'asc' }, { id: 'asc' }], take: 100, select: selection(viewer) });
  // Support's SQL projection does not fetch free-text reasons, notes, decisions or refund identifiers.
  return { role: user.role, claims: claims.map(row => serialize(row, viewer, now)) };
}
export type BuyerRefundClaims = Awaited<ReturnType<typeof buyerRefundClaims>>;
export type StaffRefundClaims = Awaited<ReturnType<typeof staffRefundClaims>>;
