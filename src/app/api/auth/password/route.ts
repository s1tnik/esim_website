import { cookies } from "next/headers";
import { z } from "zod";
import { getDb } from "@/lib/db/client";
import { setPassword } from "@/lib/auth/service";
import {
  authFailure,
  SESSION_COOKIE,
  checkOrigin,
  jsonPrivate,
  readAuthJson,
} from "@/lib/auth/http";
export async function POST(request: Request) {
  try {
    if (!checkOrigin(request))
      return jsonPrivate({ message: "Запрос отклонён." }, 403);
    const body = z
      .object({
        password: z.string().min(15).max(128),
        currentPassword: z.string().max(128).optional(),
      })
      .safeParse(await readAuthJson(request));
    if (!body.success)
      return jsonPrivate(
        { message: "Новый пароль должен содержать от 15 до 128 символов." },
        400,
      );
    await setPassword(
      getDb(),
      (await cookies()).get(SESSION_COOKIE)?.value,
      body.data.password,
      body.data.currentPassword,
    );
    return jsonPrivate({
      message: "Пароль сохранён. Остальные сеансы завершены.",
    });
  } catch (error) {
    return authFailure(error);
  }
}
