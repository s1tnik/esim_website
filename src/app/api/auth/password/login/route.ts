import { cookies } from "next/headers";
import { z } from "zod";
import { getDb } from "@/lib/db/client";
import { passwordLogin } from "@/lib/auth/service";
import {
  authFailure,
  SESSION_COOKIE,
  checkOrigin,
  cookieOptions,
  jsonPrivate,
  readAuthJson,
} from "@/lib/auth/http";
export async function POST(request: Request) {
  try {
    if (!checkOrigin(request))
      return jsonPrivate({ message: "Запрос отклонён." }, 403);
    const body = z
      .object({
        email: z.string().trim().email().max(254),
        password: z.string().min(1).max(128),
      })
      .safeParse(await readAuthJson(request));
    if (!body.success)
      return jsonPrivate({ message: "Проверьте email и пароль." }, 400);
    const session = await passwordLogin(
      getDb(),
      body.data.email,
      body.data.password,
      (await cookies()).get(SESSION_COOKIE)?.value,
    );
    const response = jsonPrivate({ user: session.user });
    response.cookies.set(
      SESSION_COOKIE,
      session.token,
      cookieOptions(session.expiresAt),
    );
    return response;
  } catch (error) {
    return authFailure(error);
  }
}
