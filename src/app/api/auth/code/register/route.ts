import { cookies } from 'next/headers';
import { z } from 'zod';
import { getDb } from '@/lib/db/client';
import { finishCodeLogin } from '@/lib/auth/codes';
import { authFailure, checkOrigin, cookieOptions, jsonPrivate, readAuthJson, SESSION_COOKIE } from '@/lib/auth/http';
export async function POST(request: Request) {
  try {
    if (!checkOrigin(request)) return jsonPrivate({ message: 'Запрос отклонён.' }, 403);
    const body = z.object({ proof: z.string().regex(/^[a-f0-9]{64}$/), name: z.string().trim().max(100), marketing: z.boolean() }).strict().safeParse(await readAuthJson(request));
    if (!body.success) return jsonPrivate({ message: 'Проверьте данные регистрации.' }, 400);
    const session = await finishCodeLogin(getDb(), body.data.proof, body.data, (await cookies()).get(SESSION_COOKIE)?.value);
    const response = jsonPrivate({ user: session.user });
    response.cookies.set(SESSION_COOKIE, session.token, cookieOptions(session.expiresAt));
    return response;
  } catch (error) { return authFailure(error); }
}
