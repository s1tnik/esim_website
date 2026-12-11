import { cookies } from "next/headers";
import { z } from "zod";
import { getDb } from "@/lib/db/client";
import { verifyLogin } from "@/lib/auth/service";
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
      .object({ token: z.string().regex(/^[a-f0-9]{64}$/), name: z.string().trim().min(1).max(100).optional(), marketing: z.boolean().optional() }).strict()
      .safeParse(await readAuthJson(request));
    if (!body.success)
      return jsonPrivate({ message: "Некорректная ссылка." }, 400);
    const session = await verifyLogin(
      getDb(),
      body.data.token,
      (await cookies()).get(SESSION_COOKIE)?.value,
      { name: body.data.name, marketing: body.data.marketing, requireName: true },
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
