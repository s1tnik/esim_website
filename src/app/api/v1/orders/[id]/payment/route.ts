import { z } from "zod";
import { checkOrigin, jsonPrivate } from "@/lib/auth/http";
import { getDb } from "@/lib/db/client";
import { buyerAccess, checkoutFailure } from "@/lib/checkout/http";
import { paymentConfig } from "@/lib/payments/config";
import { YookassaClient } from "@/lib/payments/yookassa";
import { startPayment } from "@/lib/payments/service";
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
    const config = paymentConfig();
    const { access } = await buyerAccess();
    return jsonPrivate(
      await startPayment(
        getDb(),
        access,
        id,
        config,
        new YookassaClient(config),
      ),
    );
  } catch (error) {
    return checkoutFailure(error);
  }
}
