import { z } from 'zod';
import { currentUser, jsonPrivate, checkOrigin, readAuthJson } from '@/lib/auth/http';
import { getDb } from '@/lib/db/client';
import { retryStaffJob, staffRole } from '@/lib/admin/orders';
export async function POST(request: Request) {
  if (!checkOrigin(request)) return jsonPrivate({ message: 'Запрос отклонён.' }, 403);
  const user = await currentUser();
  if (!user || !staffRole(user.role)) return jsonPrivate({ message: 'Не найдено.' }, 404);
  const data = z.object({ itemId: z.uuid(), type: z.enum(['mail', 'reconcile']) }).strict().safeParse(await readAuthJson(request));
  if (!data.success) return jsonPrivate({ message: 'Проверьте запрос.' }, 400);
  try { return jsonPrivate(await retryStaffJob(getDb(), user, data.data.itemId, data.data.type)); }
  catch { return jsonPrivate({ message: 'Задача уже выполняется или повтор недоступен. Обновите список.' }, 409); }
}
