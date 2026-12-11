import { z } from "zod";
import { checkOrigin, jsonPrivate } from "@/lib/auth/http";
import { getDb } from "@/lib/db/client";
import { buyerAccess, checkoutFailure } from "@/lib/checkout/http";
import { paymentGateway } from "@/lib/payments/runtime";
import { startPayment } from "@/lib/payments/engine";
export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    if (!checkOrigin(request))
      return jsonPrivate({ message: "Запрос отклонён." }, 403);
    const { id } = await params;
    if (!z.uuid().safeParse(id).success)
      return jsonPrivate({ message: "Заказ не найден." }, 404);
    const gateway = paymentGateway();
    const { access } = await buyerAccess();
    return jsonPrivate(
      await startPayment(
        getDb(),
        access,
        id,
        gateway,
      ),
    );
  } catch (error) {
    return checkoutFailure(error);
  }
}
