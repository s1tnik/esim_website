import { currentUser, jsonPrivate } from '@/lib/auth/http';
import { getDb } from '@/lib/db/client';
import { staffOrders, staffRole } from '@/lib/admin/orders';
export async function GET(request: Request) {
  const user = await currentUser();
  if (!user || !staffRole(user.role)) return jsonPrivate({ message: 'Не найдено.' }, 404);
  return jsonPrivate({ orders: await staffOrders(getDb(), user.role, new URL(request.url).searchParams.get('filter') === 'all' ? 'all' : 'attention') });
}
