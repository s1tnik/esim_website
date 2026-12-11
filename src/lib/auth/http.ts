import "server-only";
import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { getDb } from "@/lib/db/client";
import { authConfig } from "./config";
import { AuthError, sessionUser } from "./service";

export const SESSION_COOKIE = "esim_session";
export const privateHeaders = {
  "Cache-Control": "private, no-store, max-age=0",
  Vary: "Cookie",
  "Referrer-Policy": "no-referrer",
};
export const jsonPrivate = (data: unknown, status = 200) =>
  NextResponse.json(data, { status, headers: privateHeaders });
export function checkOrigin(request: Request) {
  return (
    request.headers.get("origin") === authConfig().origin &&
    request.headers.get("sec-fetch-site") !== "cross-site"
  );
}
export async function readAuthJson(request: Request, maxBytes = 4096): Promise<unknown> {
  if (!request.headers.get("content-type")?.startsWith("application/json"))
    return null;
  const reader = request.body?.getReader();
  if (!reader) return null;
  const chunks: Uint8Array[] = [];
  let length = 0;
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      length += value.byteLength;
      if (length > maxBytes) {
        await reader.cancel();
        return null;
      }
      chunks.push(value);
    }
    return JSON.parse(Buffer.concat(chunks).toString("utf8"));
  } catch {
    return null;
  }
}
export async function currentUser() {
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  if (!token) return null;
  return sessionUser(getDb(), token);
}
export function cookieOptions(expires: Date) {
  return {
    httpOnly: true,
    sameSite: "lax" as const,
    secure: authConfig().secure,
    path: "/",
    expires,
  };
}
export function authFailure(error: unknown) {
  if (error instanceof AuthError) {
    if (error.kind === 'resend_cooldown') {
      const response = jsonPrivate({ message: 'Повторный код можно отправить через минуту.' }, 429);
      response.headers.set('Retry-After', '60');
      return response;
    }
    if (error.kind === "rate_limit") {
      const response = jsonPrivate(
        { message: "Слишком много попыток. Попробуйте через 10 минут." },
        429,
      );
      response.headers.set("Retry-After", "600");
      return response;
    }
    if (error.kind === "unauthorized")
      return jsonPrivate({ message: "Войдите в аккаунт." }, 401);
    if (error.kind === "reauth_required")
      return jsonPrivate(
        {
          message:
            "Укажите текущий пароль или войдите по новой ссылке из письма.",
        },
        403,
      );
    if (error.kind === 'invalid_code') return jsonPrivate({ message: 'Код неверный, истёк или уже использован. Запросите новый.' }, 400);
    if (error.kind === 'name_required') return jsonPrivate({ message: 'Укажите имя для регистрации.' }, 400);
    if (error.kind === 'email_in_use') return jsonPrivate({ message: 'Этот адрес уже связан с другим профилем. Обратитесь в поддержку.' }, 409);
    return jsonPrivate(
      {
        message:
          error.kind === "invalid_link"
            ? "Ссылка недействительна или истекла. Запросите новую."
            : "Неверный email или пароль. Можно войти по ссылке из письма.",
      },
      400,
    );
  }
  return jsonPrivate(
    { message: "Сервис временно недоступен. Попробуйте позже." },
    503,
  );
}
