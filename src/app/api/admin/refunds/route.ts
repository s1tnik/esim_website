import { z } from 'zod';
import { adminUser } from '@/lib/admin/http';
import { jsonPrivate, checkOrigin, readAuthJson } from '@/lib/auth/http';
import { getDb } from '@/lib/db/client';
import { paymentGateway } from '@/lib/payments/runtime';
import { refundPreview, requestRefund, retryRefund } from '@/lib/payments/refunds';
import { refundFailure } from '@/lib/payments/refund-http';
export async function GET(request: Request) {
  if (!await adminUser()) return jsonPrivate({ message: 'Не найдено.' }, 404);
  const query = new URL(request.url).searchParams, orderId = query.get('orderId');
  if (orderId && !z.uuid().safeParse(orderId).success) return jsonPrivate({ message: 'Проверьте номер заказа.' }, 400);
  try {
    const db = getDb();
    const refunds = await db.refund.findMany({ where: orderId ? { orderId } : {}, orderBy: { createdAt: 'desc' }, take: 100, select: { id: true, orderId: true, provider: true, status: true, amountMinor: true, currency: true, testMode: true, reason: true, createdAt: true, verifiedAt: true, lastErrorCode: true, items: { select: { orderItemId: true, cashMinor: true } } } });
    return jsonPrivate({ refunds });
  } catch (error) { return refundFailure(error); }
}
const schema = z.discriminatedUnion('action', [
  z.object({ action: z.literal('preview'), orderId: z.uuid() }).strict(),
  z.object({ action: z.literal('create'), orderId: z.uuid(), itemIds: z.array(z.uuid()).min(1).max(100), key: z.uuid(), reason: z.string().trim().min(1).max(500), expectedMinor: z.number().int().positive().max(2147483647) }).strict(),
  z.object({ action: z.literal('reconcile'), id: z.uuid() }).strict(),
]);
export async function POST(request: Request) {
  if (!checkOrigin(request)) return jsonPrivate({ message: 'Запрос отклонён.' }, 403);
  const user = await adminUser(); if (!user) return jsonPrivate({ message: 'Не найдено.' }, 404);
  const input = schema.safeParse(await readAuthJson(request, 16384)); if (!input.success) return jsonPrivate({ message: 'Проверьте параметры возврата.' }, 400);
  try {
    const data = input.data, db = getDb();
    if (data.action === 'preview') {
      const preview = await refundPreview(db, user.id, data.orderId); let available = false;
      try { const gateway = paymentGateway(); const payment = await db.payment.findFirst({ where: { orderId: data.orderId, provider: gateway.provider, providerAccountId: gateway.accountId, status: 'SUCCEEDED' } }); available = Boolean(gateway.refunds && gateway.testMode && payment); } catch { /* Ozon remains unavailable until its real adapter is connected. */ }
      return jsonPrivate({ ...preview, available });
    }
    if (data.action === 'reconcile') return jsonPrivate(await retryRefund(db, user.id, data.id));
    const created = await requestRefund(db, user.id, data, paymentGateway());
    return jsonPrivate(created, 201);
  } catch (error) { return refundFailure(error); }
}
