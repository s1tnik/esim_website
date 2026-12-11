import 'server-only';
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
  const rows = await db.esim.findMany({ where: { orderItem: { refundedAt: null, refundItems: { none: { status: 'RESERVED' } }, order: { userId, status: { notIn: ['CANCELED', 'REFUNDED'] } } } }, select: { id: true, activatedAt: true, expiresAt: true, usageMb: true, usageUpdatedAt: true, orderItem: { select: { planName: true, durationDays: true, dataAllowanceMb: true, isDaily: true } } }, orderBy: { createdAt: 'desc' }, take: 100 });
  return rows.map(row => ({ id: row.id, name: row.orderItem.planName, days: row.orderItem.durationDays, activatedAt: row.activatedAt?.toISOString() ?? null, expiresAt: row.expiresAt?.toISOString() ?? null, usageMb: row.usageMb?.toString() ?? null, usageUpdatedAt: row.usageUpdatedAt?.toISOString() ?? null }));
}
