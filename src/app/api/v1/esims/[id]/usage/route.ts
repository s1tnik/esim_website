import { z } from 'zod';
import { getDb } from '@/lib/db/client';
import { buyerAccess } from '@/lib/checkout/http';
import { jsonPrivate, checkOrigin } from '@/lib/auth/http';
import { ownedEsimRow } from '@/lib/fulfillment/access';
import { TsimClient } from '@/lib/supplier/tsim';
import { tsimConfig } from '@/lib/supplier/config';
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    if (!checkOrigin(request)) return jsonPrivate({ message: 'Запрос отклонён.' }, 403);
    const { id } = await params;
    if (!z.uuid().safeParse(id).success) return jsonPrivate({ message: 'eSIM не найдена.' }, 404);
    const db = getDb(), { access } = await buyerAccess();
    const row = await ownedEsimRow(db, access, id);
    if (!row) return jsonPrivate({ message: 'eSIM не найдена.' }, 404);
    const cached = () => jsonPrivate({ usageMb: row.usageMb?.toString() ?? null, updatedAt: row.usageUpdatedAt?.toISOString() ?? null, message: 'Новые данные пока недоступны.' });
    if (!row.orderItem.plan.canQueryUsage || row.supplier !== 'tsim' || !row.orderItem.supplierOperation?.supplierOrderId || row.orderItem.isDaily || !['MB', 'KB'].includes(process.env.TSIM_USAGE_UNIT ?? '')) return cached();
    const allowed = await db.$transaction(async tx => {
      await tx.$queryRaw`SELECT id FROM "Esim" WHERE id = ${id}::uuid FOR UPDATE`;
      const key = `usage:${id}`, now = new Date();
      const previous = await tx.authRateLimit.findUnique({ where: { key } });
      if (previous && previous.expiresAt > now) return false;
      await tx.authRateLimit.upsert({ where: { key }, create: { key, count: 1, windowStart: now, expiresAt: new Date(Date.now() + 60_000) }, update: { count: 1, windowStart: now, expiresAt: new Date(Date.now() + 60_000) } });
      return true;
    });
    if (!allowed) return cached();
    const config = tsimConfig();
    if (config.account !== row.supplierAccountId) return cached();
    let data;
    try { data = await new TsimClient({ ...config, allowPurchases: false }).deviceUsage(row.deviceId, row.orderItem.supplierOperation.supplierOrderId); }
    catch { return cached(); }
    if (data.device_id !== row.deviceId || data.topup_id !== row.orderItem.supplierOperation.supplierOrderId || !data.data_usage || !/^\d+(?:\.\d+)?$/.test(data.data_usage)) return cached();
    const usage = Number(data.data_usage) / (process.env.TSIM_USAGE_UNIT === 'KB' ? 1024 : 1);
    if (!Number.isFinite(usage) || usage < 0 || usage > 1e12) return cached();
    const updated = await db.$transaction(async tx => {
      await tx.$queryRaw`SELECT id FROM "Esim" WHERE id = ${id}::uuid FOR UPDATE`;
      const latest = await tx.esim.findUniqueOrThrow({ where: { id } });
      return tx.esim.update({ where: { id }, data: { usageMb: Math.max(Number(latest.usageMb ?? 0), usage), usageUpdatedAt: new Date() } });
    });
    return jsonPrivate({ usageMb: updated.usageMb?.toString() ?? null, updatedAt: updated.usageUpdatedAt?.toISOString() ?? null, message: 'Данные обновлены.' });
  } catch { return jsonPrivate({ message: 'Не удалось обновить расход. Последние данные сохранены.' }, 503); }
}
