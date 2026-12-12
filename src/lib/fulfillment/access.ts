import 'server-only';
import {purchasedTariff,trafficSummary,activationDeadline,esimState} from './presentation';
import type { PrismaClient } from '@/generated/prisma/client';
import { orderAccessWhere, type BuyerAccess } from '@/lib/checkout/access';
import { credentialContext, credentialVault } from './credentials';
export async function ownedEsimRow(db: PrismaClient, access: BuyerAccess, id: string) {
  return db.esim.findFirst({ where: { id, orderItem: { refundedAt: null, refundItems: { none: { status: 'RESERVED' } }, order: { ...orderAccessWhere(access), status: { notIn: ['CANCELED', 'REFUNDED'] } } } }, include: { orderItem: { include: { order: true, supplierOperation: true, plan: { select: { canQueryUsage: true } } } } } });
}
export function decryptProfile(row: NonNullable<Awaited<ReturnType<typeof ownedEsimRow>>>) {
  return credentialVault().decrypt(row.credentialsEncrypted, row.encryptionKeyVersion, credentialContext(row.orderItemId, row.supplier, row.supplierAccountId));
}
export async function ownedEsims(db: PrismaClient, userId: string) {
  const rows = await db.esim.findMany({ where: { orderItem: { order: { userId, status: { not: 'CANCELED' } } } }, select: { id: true, activatedAt: true, expiresAt: true, usageMb: true, usageUpdatedAt: true, orderItem: { select: { orderId:true,refundedAt:true,refundItems:{where:{status:'RESERVED'},select:{id:true}},tariffSnapshot:true,planName: true, durationDays: true, dataAllowanceMb: true, isDaily: true,order:{select:{paidAt:true}} } } }, orderBy: { createdAt: 'desc' }, take: 100 });
  return rows.map(row => {
    const item=row.orderItem,tariff=purchasedTariff(item.tariffSnapshot,{...item,dataAllowanceMb:item.dataAllowanceMb?.toString()??null});
    const traffic=trafficSummary({allowanceMb:item.dataAllowanceMb?.toString()??null,usageMb:row.usageMb?.toString()??null,daily:item.isDaily,unlimited:Boolean(tariff.unlimited)});
    const deadline=activationDeadline(item.order.paidAt?.toISOString()??null,tariff.activationWindowDays);
    return { id:row.id,orderId:item.orderId,name:item.planName,days:item.durationDays,country:tariff.country,traffic,deadline,canOpen:!item.refundedAt&&!item.refundItems.length,activatedAt:row.activatedAt?.toISOString()??null,expiresAt:row.expiresAt?.toISOString()??null,usageUpdatedAt:row.usageUpdatedAt?.toISOString()??null,state:esimState({activatedAt:row.activatedAt?.toISOString()??null,expiresAt:row.expiresAt?.toISOString()??null,deadline,remainingMb:traffic.remainingMb,refunded:Boolean(item.refundedAt),refundPending:Boolean(item.refundItems.length)}) };
  });
}
