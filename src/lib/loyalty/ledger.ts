import { activeClaimStatuses } from '@/lib/refund-claims/constants';
import type { Prisma } from '@/generated/prisma/client';
import { bonusDates } from '@/lib/pricing/quote';
import { integer, sum } from '@/lib/pricing/money';
type Tx = Prisma.TransactionClient;
export const lockLoyalty = async (tx: Tx, userId: string) => {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`loyalty:${userId}`}, 0))`;
};
async function entry(tx: Tx, lotId: string, eventKey: string, kind: string, points: number) {
  await tx.bonusEntry.create({ data: { lotId, eventKey, kind, points } });
}
const owner = (userId: string) => ({ orderItem: { order: { userId, channel: 'WEBSITE' as const } } });
const available = (userId: string, now: Date) => ({ ...owner(userId), orderItem: { ...owner(userId).orderItem, NOT: { refundClaim: { is: { status: { in: activeClaimStatuses } } } }, OR: [{ esim: { isNot: null } }, { order: { status: 'DELIVERED' as const } }] }, canceledAt: null, frozenAt: null, remaining: { gt: 0 }, availableAt: { lte: now }, expiresAt: { gt: now } });
export async function settleDebts(tx: Tx, userId: string, now = new Date()) {
  const debts = await tx.bonusDebt.findMany({ where: { owed: { gt: 0 }, lot: owner(userId) }, orderBy: [{ createdAt: 'asc' }, { id: 'asc' }] });
  for (const debt of debts) {
    let owed = debt.owed;
    const lots = await tx.bonusLot.findMany({ where: available(userId, now), orderBy: [{ expiresAt: 'asc' }, { id: 'asc' }] });
    for (const lot of lots) {
      const points = Math.min(owed, lot.remaining); if (!points) break;
      await tx.bonusLot.update({ where: { id: lot.id }, data: { remaining: { decrement: points } } });
      const settlement = await tx.bonusDebtSettlement.create({ data: { debtId: debt.id, lotId: lot.id, amount: points } });
      await entry(tx, lot.id, `debt-payment:${settlement.id}`, 'DEBT_PAYMENT', -points);
      owed -= points;
    }
    await tx.bonusDebt.update({ where: { id: debt.id }, data: { owed } });
    if (owed) break;
  }
}
export async function loyaltyStateTx(tx: Tx, userId: string, now = new Date()) {
  await lockLoyalty(tx, userId);
  await settleDebts(tx, userId, now);
  return readLoyaltyStateTx(tx,userId,now);
}
export async function readLoyaltyStateTx(tx:Tx,userId:string,now=new Date()) {
  const cash = await tx.orderItem.findMany({ where: { refundedAt: null, order: { userId, channel: 'WEBSITE', currency: 'RUB', paidAt: { not: null }, status: { notIn: ['CANCELED', 'REFUNDED'] } } }, select: { cashPaidMinor: true, unitPriceMinor: true } });
  const lots = await tx.bonusLot.findMany({ where: { ...owner(userId), canceledAt: null }, select: { remaining: true, availableAt: true, expiresAt: true, frozenAt: true, orderItem: { select: { refundClaim: { select: { status: true } }, esim: { select: { id: true } }, order: { select: { status: true } } } } } });
  const debt = await tx.bonusDebt.aggregate({ where: { lot: owner(userId) }, _sum: { owed: true } });
  let availablePoints = 0, pendingPoints = 0, frozenPoints = 0;
  for (const lot of lots) {
    if (lot.expiresAt <= now) continue;
    if (lot.frozenAt || lot.orderItem.refundClaim && activeClaimStatuses.includes(lot.orderItem.refundClaim.status)) frozenPoints += lot.remaining;
    else if (lot.availableAt > now) pendingPoints += lot.remaining;
    else if (!lot.orderItem.esim && lot.orderItem.order.status !== 'DELIVERED') frozenPoints += lot.remaining;
    else availablePoints += lot.remaining;
  }
  return { lifetimeNetCashMinor: sum(cash.map(item => item.cashPaidMinor ?? item.unitPriceMinor)), availablePoints, pendingPoints, frozenPoints, debtPoints: debt._sum.owed ?? 0 };
}
export async function reservePoints(tx: Tx, userId: string, itemId: string, amount: number, now = new Date()) {
  integer(amount); if (!amount) return;
  await lockLoyalty(tx, userId); await settleDebts(tx, userId, now);
  const item = await tx.orderItem.findFirst({ where: { id: itemId, order: { userId, channel: 'WEBSITE', status: 'PENDING_PAYMENT' } } });
  if (!item || item.bonusSpentPoints !== amount || await tx.bonusUse.count({ where: { orderItemId: itemId } })) throw new Error('INVALID_RESERVATION');
  const lots = await tx.bonusLot.findMany({ where: available(userId, now), orderBy: [{ expiresAt: 'asc' }, { id: 'asc' }] });
  if (sum(lots.map(lot => lot.remaining)) < amount) throw new Error('INSUFFICIENT_POINTS');
  let remaining = amount;
  for (const lot of lots) {
    const points = Math.min(remaining, lot.remaining); if (!points) break;
    await tx.bonusLot.update({ where: { id: lot.id }, data: { remaining: { decrement: points } } });
    const use = await tx.bonusUse.create({ data: { lotId: lot.id, orderItemId: itemId, amount: points } });
    await entry(tx, lot.id, `reserve:${use.id}`, 'RESERVE', -points); remaining -= points;
  }
}
// Restoring a canceled source reduces its debt. Settled debt is unwound through its original funding lots.
// A funding lot may itself have been canceled later: process the cancellation graph iteratively.
async function creditLot(tx: Tx, lotId: string, points: number, eventKey: string) {
  const queue = [{ lotId, points, eventKey }];
  while (queue.length) {
    const task = queue.pop()!;
    const lot = await tx.bonusLot.findUniqueOrThrow({ where: { id: task.lotId } });
    if (!lot.canceledAt) {
      await tx.bonusLot.update({ where: { id: lot.id }, data: { remaining: { increment: task.points } } });
      await entry(tx, lot.id, task.eventKey, 'RESTORE', task.points); continue;
    }
    await entry(tx, lot.id, task.eventKey, 'DEBT_RETURN', task.points);
    const debt = await tx.bonusDebt.findUniqueOrThrow({ where: { lotId: lot.id } });
    const reduction = Math.min(debt.owed, task.points);
    if (reduction) await tx.bonusDebt.update({ where: { id: debt.id }, data: { owed: { decrement: reduction } } });
    let rest = task.points - reduction;
    if (!rest) continue;
    const settlements = await tx.bonusDebtSettlement.findMany({ where: { debtId: debt.id }, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }] });
    for (const settlement of settlements) {
      const value = Math.min(rest, settlement.amount - settlement.restored); if (!value) continue;
      await tx.bonusDebtSettlement.update({ where: { id: settlement.id }, data: { restored: { increment: value } } });
      queue.push({ lotId: settlement.lotId, points: value, eventKey: `debt-restore:${settlement.id}:${settlement.restored + value}` });
      rest -= value; if (!rest) break;
    }
    if (rest) throw new Error('BONUS_DEBT_INVARIANT');
  }
}
export async function restoreItemPoints(tx: Tx, itemId: string) {
  const uses = await tx.bonusUse.findMany({ where: { orderItemId: itemId } });
  for (const use of uses) {
    const amount = use.amount - use.restored; if (!amount) continue;
    await creditLot(tx, use.lotId, amount, `restore:${use.id}`);
    await tx.bonusUse.update({ where: { id: use.id }, data: { restored: use.amount } });
  }
}
export async function reverseItemBonuses(tx: Tx, itemId: string, now = new Date()) {
  const item = await tx.orderItem.findUniqueOrThrow({ where: { id: itemId }, include: { order: true, bonusLot: true } });
  if (item.order.userId) await lockLoyalty(tx, item.order.userId);
  if (!item.refundedAt) throw new Error('REFUND_NOT_VERIFIED');
  // Called in the transaction recording a verified provider refund.
  await restoreItemPoints(tx, itemId);
  const lot = await tx.bonusLot.findUnique({ where: { orderItemId: itemId } });
  if (lot && !lot.canceledAt) {
    await tx.bonusLot.update({ where: { id: lot.id }, data: { remaining: 0, canceledAt: now } });
    await tx.bonusDebt.create({ data: { lotId: lot.id, owed: lot.amount - lot.remaining } });
    await entry(tx, lot.id, `annul:${lot.id}`, 'ANNUL', -lot.remaining);
    if (lot.amount > lot.remaining) await entry(tx, lot.id, `debt-created:${lot.id}`, 'DEBT', lot.amount - lot.remaining);
  }
  if (item.order.userId) await settleDebts(tx, item.order.userId, now);
}
export async function earnOrderBonuses(tx: Tx, orderId: string, paidAt: Date) {
  const order = await tx.order.findUniqueOrThrow({ where: { id: orderId }, include: { items: true } });
  if (order.channel !== 'WEBSITE' || !order.pricingSnapshot) return;
  if (!order.paidAt || !await tx.payment.count({ where: { orderId, status: 'SUCCEEDED', verifiedAt: { not: null }, amountMinor: order.totalMinor, currency: order.currency } })) throw new Error('PAYMENT_NOT_VERIFIED');
  if (order.userId) await lockLoyalty(tx, order.userId);
  for (const item of order.items) {
    if (!item.bonusEarnedPoints || item.refundedAt) continue;
    const existing = await tx.bonusLot.findUnique({ where: { orderItemId: item.id } }); if (existing) continue;
    const lot = await tx.bonusLot.create({ data: { orderItemId: item.id, amount: item.bonusEarnedPoints, remaining: item.bonusEarnedPoints, ...bonusDates(paidAt) } });
    await entry(tx, lot.id, `earn:${item.id}`, 'EARN', item.bonusEarnedPoints);
  }
}
