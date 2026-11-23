import { checkOrigin, cookieOptions, jsonPrivate } from "@/lib/auth/http";
import { getDb } from "@/lib/db/client";
import {
  buyerAccess,
  checkoutFailure,
  GUEST_COOKIE,
} from "@/lib/checkout/http";
import { createGuestSession } from "@/lib/checkout/access";
import { paymentConfig } from "@/lib/payments/config";
export async function POST(request: Request) {
  try {
    if (!checkOrigin(request))
      return jsonPrivate({ message: "Запрос отклонён." }, 403);
    paymentConfig();
    const { user, access } = await buyerAccess();
    const response = jsonPrivate({ ok: true });
    if (!user && !access.guestSessionId) {
      const guest = await createGuestSession(getDb());
      response.cookies.set(
        GUEST_COOKIE,
        guest.token,
        cookieOptions(guest.expiresAt),
      );
    }
    return response;
  } catch (error) {
    return checkoutFailure(error);
  }
}
