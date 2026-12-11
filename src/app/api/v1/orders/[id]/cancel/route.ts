import { z } from 'zod';
import { checkOrigin, jsonPrivate } from '@/lib/auth/http';
import { buyerAccess, checkoutFailure } from '@/lib/checkout/http';
import { cancelUnstartedOrder } from '@/lib/checkout/cancel';
import { getDb } from '@/lib/db/client';
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  if (!checkOrigin(request)) return jsonPrivate({ message: 'Запрос отклонён.' }, 403);
  const { id } = await params; if (!z.uuid().safeParse(id).success) return jsonPrivate({ message: 'Заказ не найден.' }, 404);
  try { const { access } = await buyerAccess(); const result = await cancelUnstartedOrder(getDb(), id, access); return jsonPrivate(result, result.canceled ? 200 : 409); }
  catch (error) { return checkoutFailure(error); }
}
