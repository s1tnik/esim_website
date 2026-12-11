import { z } from 'zod';
import { currentUser, checkOrigin, jsonPrivate, readAuthJson } from '@/lib/auth/http';
import { getDb } from '@/lib/db/client';
import { staffRefundClaims } from '@/lib/refund-claims/read';
import { changeRefundClaim, createRefundClaim } from '@/lib/refund-claims/service';
import { staffClaimInput } from '@/lib/refund-claims/input';
import { claimFailure } from '@/lib/refund-claims/http';
import { paymentGateway } from '@/lib/payments/runtime';
export async function GET(request: Request) {
  const user = await currentUser(); if (!user || !['ADMIN','SUPPORT'].includes(user.role)) return jsonPrivate({ message: 'Не найдено.' }, 404);
  const params = new URL(request.url).searchParams; if ([...params.keys()].some(key => key !== 'all' || params.getAll(key).length !== 1) || params.has('all') && !['true','false'].includes(params.get('all')!)) return jsonPrivate({ message: 'Проверьте фильтр.' }, 400);
  try { let paymentsAvailable = false; if (user.role === 'ADMIN') try { const gateway = paymentGateway(); paymentsAvailable = Boolean(gateway.testMode && gateway.refunds); } catch {} return jsonPrivate({ ...await staffRefundClaims(getDb(), user.id, params.get('all') === 'true'), paymentsAvailable }); } catch (error) { return claimFailure(error); }
}
export async function POST(request: Request) {
  if (!checkOrigin(request)) return jsonPrivate({ message: 'Запрос отклонён.' }, 403);
  const user = await currentUser(); if (!user || !['ADMIN','SUPPORT'].includes(user.role)) return jsonPrivate({ message: 'Не найдено.' }, 404);
  const input = z.object({ action: z.enum(['create','change']), data: z.unknown() }).strict().safeParse(await readAuthJson(request, 16384)); if (!input.success) return jsonPrivate({ message: 'Проверьте заявку.' }, 400);
  try {
    if (input.data.action === 'create') { const data = staffClaimInput.safeParse(input.data.data); if (!data.success) return jsonPrivate({ message: 'Проверьте заказ, позицию и время первого обращения.' }, 400); return jsonPrivate(await createRefundClaim(getDb(), { kind: 'staff', userId: user.id }, data.data.orderId, data.data), 201); }
    let gateway; try { gateway = paymentGateway(); } catch {}
    return jsonPrivate(await changeRefundClaim(getDb(), user.id, input.data.data, gateway));
  } catch (error) { return claimFailure(error); }
}
