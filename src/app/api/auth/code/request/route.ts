import { z } from 'zod';
import { cookies } from 'next/headers';
import { getDb } from '@/lib/db/client';
import { requestEmailCode } from '@/lib/auth/codes';
import { sendEmailCode } from '@/lib/auth/mail';
import { authFailure, checkOrigin, currentUser, jsonPrivate, readAuthJson } from '@/lib/auth/http';
import { GUEST_COOKIE } from '@/lib/checkout/http';
import { guestSession } from '@/lib/checkout/access';
export async function POST(request: Request) {
  try {
    if (!checkOrigin(request)) return jsonPrivate({ message: 'Запрос отклонён.' }, 403);
    const body = z.object({ email: z.string().trim().email().max(254), purpose: z.enum(['LOGIN', 'CHECKOUT', 'EMAIL_OLD', 'EMAIL_NEW']), oldProof: z.string().regex(/^[a-f0-9]{64}$/).optional() }).strict().safeParse(await readAuthJson(request));
    if (!body.success) return jsonPrivate({ message: 'Проверьте адрес почты.' }, 400);
    const db = getDb();
    let binding = 'login', email = body.data.email;
    if (body.data.purpose === 'CHECKOUT') {
      const guest = await guestSession(db, (await cookies()).get(GUEST_COOKIE)?.value);
      if (!guest) return jsonPrivate({ message: 'Обновите оформление заказа.' }, 401);
      binding = guest.id;
    } else if (body.data.purpose.startsWith('EMAIL_')) {
      const user = await currentUser();
      if (!user) return jsonPrivate({ message: 'Войдите в аккаунт.' }, 401);
      binding = user.id;
      if (body.data.purpose === 'EMAIL_OLD') email = user.email;
    }
    return jsonPrivate(await requestEmailCode(db, { ...body.data, email, binding }, sendEmailCode));
  } catch (error) { return authFailure(error); }
}
