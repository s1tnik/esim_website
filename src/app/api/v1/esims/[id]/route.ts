import {purchasedTariff,activationDeadline} from '@/lib/fulfillment/presentation';
import { z } from 'zod';
import { trafficSummary } from '@/lib/fulfillment/traffic';
import { getDb } from '@/lib/db/client';
import { buyerAccess } from '@/lib/checkout/http';
import { jsonPrivate } from '@/lib/auth/http';
import { ownedEsimRow, decryptProfile } from '@/lib/fulfillment/access';
export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  let stage = "access";
  try {
    const { id } = await params;
    if (!z.uuid().safeParse(id).success) return jsonPrivate({ message: 'eSIM не найдена.' }, 404);
    const { access } = await buyerAccess();
    const row = await ownedEsimRow(getDb(), access, id);
    if (!row) return jsonPrivate({ message: 'eSIM не найдена.' }, 404);
    stage = "decrypt";
    const credentials = decryptProfile(row);
    stage = "audit";
    await getDb().auditLog.create({ data: { actorId: access.userId, action: 'esim.credentials_viewed', entityType: 'Esim', entityId: row.id } });
    const snapshot = row.orderItem.tariffSnapshot;
    const unlimited = !!snapshot && typeof snapshot === 'object' && !Array.isArray(snapshot) && snapshot.unlimited === true;
    const traffic = trafficSummary({ allowanceMb: row.orderItem.dataAllowanceMb?.toString() ?? null, usageMb: row.usageMb?.toString() ?? null, daily: row.orderItem.isDaily, unlimited });
    const tariff=purchasedTariff(row.orderItem.tariffSnapshot,{...row.orderItem,dataAllowanceMb:row.orderItem.dataAllowanceMb?.toString()??null});
    return jsonPrivate({ deadline:activationDeadline(row.orderItem.order.paidAt?.toISOString()??null,tariff.activationWindowDays),tariff, traffic, id: row.id, orderId: row.orderItem.orderId, name: row.orderItem.planName, days: row.orderItem.durationDays, deviceId: row.deviceId, ...credentials, activatedAt: row.activatedAt?.toISOString() ?? null, expiresAt: row.expiresAt?.toISOString() ?? null, usageMb: row.usageMb?.toString() ?? null, usageUpdatedAt: row.usageUpdatedAt?.toISOString() ?? null, canQueryUsage: row.orderItem.plan.canQueryUsage && row.supplier === 'tsim' });
  } catch (error) { console.error("esim_read_failed", stage, error instanceof Error ? error.name : "unknown"); return jsonPrivate({ message: 'Данные установки временно недоступны.' }, 503); }
}
