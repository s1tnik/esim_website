import { z } from 'zod';
import { getDb } from '@/lib/db/client';
import { updateProfile } from '@/lib/auth/codes';
import { authFailure, checkOrigin, currentUser, jsonPrivate, readAuthJson } from '@/lib/auth/http';
export async function PATCH(request: Request) {
  try {
    if (!checkOrigin(request)) return jsonPrivate({ message: 'Запрос отклонён.' }, 403);
    const user = await currentUser();
    if (!user) return jsonPrivate({ message: 'Войдите в аккаунт.' }, 401);
    const body = z.object({ name: z.string().trim().min(1).max(100), marketing: z.boolean() }).strict().safeParse(await readAuthJson(request));
    if (!body.success) return jsonPrivate({ message: 'Проверьте имя.' }, 400);
    await updateProfile(getDb(), user.id, body.data.name, body.data.marketing);
    return jsonPrivate({ ok: true });
  } catch (error) { return authFailure(error); }
}
