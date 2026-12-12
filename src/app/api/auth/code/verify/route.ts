import { cookies } from 'next/headers';
import { z } from 'zod';
import { getDb } from '@/lib/db/client';
import { verifyEmailCode, finishCodeLogin, changeEmail } from '@/lib/auth/codes';
import { AuthError, sessionInfo } from '@/lib/auth/service';
import { authFailure, checkOrigin, cookieOptions, currentUser, jsonPrivate, readAuthJson, SESSION_COOKIE } from '@/lib/auth/http';
import { GUEST_COOKIE } from '@/lib/checkout/http';
import { guestSession } from '@/lib/checkout/access';
export async function POST(request: Request) {
  try {
    if (!checkOrigin(request)) return jsonPrivate({ message: 'Запрос отклонён.' }, 403);
    const body = z.object({ challengeId: z.uuid(), code: z.string().regex(/^\d{6}$/), purpose: z.enum(['LOGIN', 'CHECKOUT', 'EMAIL_OLD', 'EMAIL_NEW']) }).strict().safeParse(await readAuthJson(request));
    if (!body.success) return jsonPrivate({ message: 'Введите шестизначный код.' }, 400);
    const db = getDb(), cookieStore = await cookies();
    let binding = 'login';
    const sessionToken = cookieStore.get(SESSION_COOKIE)?.value;
    if (body.data.purpose === 'CHECKOUT') {
      const guest = await guestSession(db, cookieStore.get(GUEST_COOKIE)?.value);
      if (!guest) throw new AuthError('unauthorized');
      binding = guest.id;
    } else if (body.data.purpose.startsWith('EMAIL_')) {
      const user = await currentUser();
      if (!user) throw new AuthError('unauthorized');
      binding = user.id;
    }
    const verified = await verifyEmailCode(db, { ...body.data, binding });
    if (body.data.purpose === 'LOGIN') {
      try {
        const session = await finishCodeLogin(db, verified.proof, undefined, sessionToken);
        const response = jsonPrivate({ ok: true, user: session.user });
        response.cookies.set(SESSION_COOKIE, session.token, cookieOptions(session.expiresAt));
        return response;
      } catch (error) {
        // Keep the old registration-step flag for tabs opened before the update.
        // The name itself is optional in the current form and server validator.
        if (error instanceof AuthError && error.kind === 'registration_required') return jsonPrivate({ requiresRegistration: true, requiresName: true, proof: verified.proof, email: verified.email });
        throw error;
      }
    }
    if (body.data.purpose === 'EMAIL_NEW') {
      const session = await sessionInfo(db, sessionToken);
      if (!session) throw new AuthError('unauthorized');
      await changeEmail(db, binding, verified.proof, session.id);
      return jsonPrivate({ ok: true, email: verified.email });
    }
    return jsonPrivate({ ok: true, email: verified.email, ...(body.data.purpose === 'EMAIL_OLD' ? { proof: verified.proof } : {}) });
  } catch (error) { return authFailure(error); }
}
