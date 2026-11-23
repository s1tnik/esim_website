import { z } from "zod";
import { getDb } from "@/lib/db/client";
import { requestLogin } from "@/lib/auth/service";
import { sendLoginLink } from "@/lib/auth/mail";
import {
  authFailure,
  checkOrigin,
  jsonPrivate,
  readAuthJson,
} from "@/lib/auth/http";

export async function POST(request: Request) {
  try {
    if (!checkOrigin(request))
      return jsonPrivate(
        { message: "Запрос отклонён. Обновите страницу." },
        403,
      );
    const body = z
      .object({ email: z.string().trim().email().max(254) })
      .safeParse(await readAuthJson(request));
    if (!body.success)
      return jsonPrivate({ message: "Введите корректный email." }, 400);
    await requestLogin(getDb(), body.data.email, sendLoginLink);
    return jsonPrivate({
      message: "Письмо отправлено. Ссылка действует 10 минут.",
    });
  } catch (error) {
    return authFailure(error);
  }
}
