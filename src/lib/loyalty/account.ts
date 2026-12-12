import { activeClaimStatuses } from '@/lib/refund-claims/constants';
import type { PrismaClient } from '@/generated/prisma/client';
import { loyaltyStateTx } from './ledger';
import { loyaltyTier } from '@/lib/pricing/quote';
export async function loyaltyAccount(db: PrismaClient, userId: string) {
  return db.$transaction(async tx => {
    const state = await loyaltyStateTx(tx, userId);
    const reserved = await tx.bonusUse.findMany({ where: { orderItem: { order: { userId, channel: 'WEBSITE', paidAt: null, status: { in: ['PENDING_PAYMENT', 'NEEDS_REVIEW'] } } } }, select: { amount: true, restored: true } });
    const lots = await tx.bonusLot.findMany({ where: { orderItem: { order: { userId, channel: 'WEBSITE' } }, canceledAt: null, remaining: { gt: 0 }, expiresAt: { gt: new Date() } }, select: { id: true, remaining: true, availableAt: true, expiresAt: true, frozenAt: true, orderItem: { select: { refundClaim: { select: { status: true } }, esim: { select: { id: true } }, order: { select: { status: true } } } } }, orderBy: { expiresAt: 'asc' }, take: 100 });
    const entries = await tx.bonusEntry.findMany({ where: { lot: { orderItem: { order: { userId, channel: 'WEBSITE' } } } }, select: { id: true, kind: true, points: true, createdAt: true, lot: { select: { orderItem: { select: { orderId: true, planName: true } } } } }, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], take: 50 });
    const expired=await tx.bonusLot.findMany({where:{orderItem:{order:{userId,channel:'WEBSITE'}},canceledAt:null,remaining:{gt:0},expiresAt:{lte:new Date()}},select:{id:true,remaining:true,expiresAt:true,orderItem:{select:{orderId:true,planName:true}}},orderBy:{expiresAt:'desc'},take:50});
    return { ...state, tier: loyaltyTier(state.lifetimeNetCashMinor), reservedPoints: reserved.reduce((n, use) => n + use.amount - use.restored, 0),
      lots: lots.map(lot => ({ id: lot.id, points: lot.remaining, availableAt: lot.availableAt.toISOString(), expiresAt: lot.expiresAt.toISOString(), frozen: Boolean(lot.frozenAt) || Boolean(lot.orderItem.refundClaim && activeClaimStatuses.includes(lot.orderItem.refundClaim.status)) || (lot.availableAt <= new Date() && !lot.orderItem.esim && lot.orderItem.order.status !== 'DELIVERED') })),
      expiredLots:expired.map(lot=>({id:lot.id,points:lot.remaining,expiresAt:lot.expiresAt.toISOString(),orderId:lot.orderItem.orderId,name:lot.orderItem.planName})),
      entries:entries.map(entry=>({id:entry.id,kind:entry.kind,points:entry.points,createdAt:entry.createdAt.toISOString(),orderId:entry.lot.orderItem.orderId,name:entry.lot.orderItem.planName})) };
  });
}
