import { cookies } from "next/headers";
import { getDb } from "@/lib/db/client";
import { revokeSession } from "@/lib/auth/service";
import {
  authFailure,
  SESSION_COOKIE,
  checkOrigin,
  cookieOptions,
  jsonPrivate,
} from "@/lib/auth/http";
export async function POST(request: Request) {
  try {
    if (!checkOrigin(request))
      return jsonPrivate({ message: "Запрос отклонён." }, 403);
    await revokeSession(getDb(), (await cookies()).get(SESSION_COOKIE)?.value);
    const response = jsonPrivate({ ok: true });
    response.cookies.set(SESSION_COOKIE, "", cookieOptions(new Date(0)));
    return response;
  } catch (error) {
    return authFailure(error);
  }
}
