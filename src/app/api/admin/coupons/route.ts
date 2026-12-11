import { z } from 'zod';
import { adminUser } from '@/lib/admin/http';
import { getDb } from '@/lib/db/client';
import { checkOrigin, jsonPrivate, readAuthJson } from '@/lib/auth/http';
const schema = z.discriminatedUnion('action', [
  z.object({ action: z.literal('create'), code: z.string().trim().toUpperCase().regex(/^[A-Z0-9_-]{1,64}$/), type: z.enum(['FIXED', 'PERCENT']), value: z.number().int().positive().max(2_147_483_647), startsAt: z.iso.datetime(), endsAt: z.iso.datetime(), firstPurchase: z.boolean(), maxUses: z.number().int().positive().max(1_000_000).nullable(), perBuyerLimit: z.number().int().positive().max(1000), minSubtotalMinor: z.number().int().min(0).max(2_147_483_647), planIds: z.array(z.uuid()).max(1000), enabled: z.boolean() }).strict(),
  z.object({ action: z.literal('toggle'), id: z.uuid(), enabled: z.boolean() }).strict(),
]);
export async function GET() {
  if (!await adminUser()) return jsonPrivate({ message: 'Не найдено.' }, 404);
  const db = getDb();
  const coupons = await db.coupon.findMany({ orderBy: { createdAt: 'desc' }, take: 100 });
  const counts = await db.couponUse.groupBy({ by: ['couponId', 'status'], where: { couponId: { in: coupons.map(coupon => coupon.id) } }, _count: true });
  return jsonPrivate({ coupons: coupons.map(coupon => ({ ...coupon, reserved: counts.find(row => row.couponId === coupon.id && row.status === 'RESERVED')?._count ?? 0, consumed: counts.find(row => row.couponId === coupon.id && row.status === 'CONSUMED')?._count ?? 0 })) });
}
export async function POST(request: Request) {
  if (!checkOrigin(request)) return jsonPrivate({ message: 'Запрос отклонён.' }, 403);
  const user = await adminUser(); if (!user) return jsonPrivate({ message: 'Не найдено.' }, 404);
  const parsed = schema.safeParse(await readAuthJson(request, 64 * 1024)); if (!parsed.success) return jsonPrivate({ message: 'Проверьте условия промокода.' }, 400);
  try {
    const data = parsed.data;
    await getDb().$transaction(async tx => {
      let id;
      if (data.action === 'toggle') {
        id = data.id; await tx.coupon.update({ where: { id }, data: { enabled: data.enabled } });
      } else {
        if (new Date(data.endsAt) <= new Date(data.startsAt) || (data.type === 'PERCENT' && data.value > 100)) throw new Error('INVALID');
        if (data.planIds.length && await tx.plan.count({ where: { id: { in: [...new Set(data.planIds)] } } }) !== new Set(data.planIds).size) throw new Error('INVALID_PLANS');
        const { action: _, ...fields } = data; id = (await tx.coupon.create({ data: { ...fields, startsAt: new Date(data.startsAt), endsAt: new Date(data.endsAt) } })).id;
      }
      await tx.auditLog.create({ data: { actorId: user.id, action: `coupon.${data.action}`, entityType: 'Coupon', entityId: id } });
    });
    return jsonPrivate({ saved: true });
  } catch { return jsonPrivate({ message: 'Не удалось сохранить: проверьте уникальность кода и условия.' }, 409); }
}
