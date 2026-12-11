import "server-only";
import { cookies } from "next/headers";
import { getDb } from "@/lib/db/client";
import { currentUser, jsonPrivate } from "@/lib/auth/http";
import { guestSession } from "./access";
import { CheckoutError } from "./orders";
import { PaymentError } from "@/lib/payments/config";
export const GUEST_COOKIE = "esim_guest";
export async function buyerAccess() {
  const [user, guest] = await Promise.all([
    currentUser(),
    guestSession(getDb(), (await cookies()).get(GUEST_COOKIE)?.value),
  ]);
  return {
    user,
    access: {
      ...(user ? { userId: user.id } : {}),
      ...(guest ? { guestSessionId: guest.id } : {}),
    },
  };
}
export function checkoutFailure(error: unknown) {
  if (error instanceof CheckoutError) {
    const errors = {
      promotion_invalid: [409, "Промокод недоступен для этого заказа. Проверьте условия или уберите его."],
      email_unverified: [403, "Подтвердите почту кодом перед оформлением."],
      not_available: [409, "Тариф сейчас недоступен. Выберите другой."],
      price_changed: [
        409,
        "Цена изменилась. Обновите тариф перед оформлением.",
      ],
      conflict: [409, "Данные заказа изменились. Начните оформление заново."],
      unauthorized: [401, "Не удалось подтвердить доступ. Обновите страницу."],
      not_found: [404, "Заказ не найден."],
      rate_limit: [429, "Слишком много заказов. Попробуйте через 10 минут."],
    } as const;
    const [status, message] = errors[error.kind];
    return jsonPrivate({ code: error.kind.toUpperCase(), message }, status);
  }
  if (error instanceof PaymentError) {
    const message =
      error.kind === "not_configured"
        ? "Оплата пока не подключена. Деньги не списаны."
        : error.kind === "needs_review"
          ? "Платёж требует проверки. Не создавайте повторный платёж."
          : error.kind === "canceled"
            ? "Оплата отменена. Можно оформить новый заказ."
            : "Не удалось подтвердить результат оплаты. Сохраните страницу заказа и повторите проверку позже.";
    return jsonPrivate(
      { code: error.kind.toUpperCase(), message },
      error.kind === "not_configured" ? 503 : 409,
    );
  }
  return jsonPrivate(
    {
      code: "SERVICE_UNAVAILABLE",
      message: "Сервис временно недоступен. Попробуйте позже.",
    },
    503,
  );
}
