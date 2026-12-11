import { checkOrigin, cookieOptions, jsonPrivate } from "@/lib/auth/http";
import { getDb } from "@/lib/db/client";
import {
  buyerAccess,
  checkoutFailure,
  GUEST_COOKIE,
} from "@/lib/checkout/http";
import { createGuestSession } from "@/lib/checkout/access";
import { paymentGateway } from "@/lib/payments/runtime";
export async function POST(request: Request) {
  try {
    if (!checkOrigin(request))
      return jsonPrivate({ message: "Запрос отклонён." }, 403);
    paymentGateway();
    const { user, access } = await buyerAccess();
    const verified = access.guestSessionId ? await getDb().guestSession.findUnique({ where: { id: access.guestSessionId }, select: { verifiedEmail: true, emailVerifiedAt: true } }) : null;
    const response = jsonPrivate({ ok: true, verifiedEmail: verified?.emailVerifiedAt && verified.emailVerifiedAt.getTime() > Date.now() - 15 * 60_000 ? verified.verifiedEmail : null });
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
