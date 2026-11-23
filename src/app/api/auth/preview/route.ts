import { z } from "zod";
import { getDb } from "@/lib/db/client";
import { previewLogin } from "@/lib/auth/service";
import {
  authFailure,
  checkOrigin,
  jsonPrivate,
  readAuthJson,
} from "@/lib/auth/http";
export async function POST(request: Request) {
  try {
    if (!checkOrigin(request))
      return jsonPrivate({ message: "Запрос отклонён." }, 403);
    const body = z
      .object({ token: z.string().regex(/^[a-f0-9]{64}$/) })
      .safeParse(await readAuthJson(request));
    if (!body.success)
      return jsonPrivate({ message: "Некорректная ссылка." }, 400);
    return jsonPrivate(await previewLogin(getDb(), body.data.token));
  } catch (error) {
    return authFailure(error);
  }
}
