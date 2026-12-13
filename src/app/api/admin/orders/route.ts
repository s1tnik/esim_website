import { z } from 'zod';
import { checkOrigin, currentUser, jsonPrivate, readAuthJson } from '@/lib/auth/http';
import { getDb } from '@/lib/db/client';
import { staffOrders, staffRole } from '@/lib/admin/orders';
export async function GET(request: Request) {
  const user = await currentUser();
  if (!user || !staffRole(user.role)) return jsonPrivate({ message: 'Не найдено.' }, 404);
  const params = new URL(request.url).searchParams;
  return jsonPrivate({ orders: await staffOrders(getDb(), user.role, params.get('filter') === 'all' ? 'all' : 'attention', '') });
}

export async function POST(request: Request) {
  if (!checkOrigin(request)) return jsonPrivate({ message: 'Запрос отклонён.' }, 403);
  const user = await currentUser();
  if (!user || !staffRole(user.role)) return jsonPrivate({ message: 'Не найдено.' }, 404);
  const input = z.object({ query: z.string().trim().min(1).max(320) }).strict().safeParse(await readAuthJson(request));
  if (!input.success) return jsonPrivate({ message: 'Введите номер заказа или email.' }, 400);
  const orders = await staffOrders(getDb(), user.role, 'all', input.data.query);
  return jsonPrivate({ orders });
}
