import { pricingFields } from "@/lib/checkout/input";
import { z } from "zod";
import { getDb } from "@/lib/db/client";
import { checkOrigin, jsonPrivate, readAuthJson } from "@/lib/auth/http";
import { buyerAccess, checkoutFailure } from "@/lib/checkout/http";
import { createOrder, CheckoutError } from "@/lib/checkout/orders";
import { PaymentError } from "@/lib/payments/config";
import { paymentGateway } from "@/lib/payments/runtime";
export async function POST(request: Request) {
  try {
    if (!checkOrigin(request))
      return jsonPrivate({ message: "Запрос отклонён." }, 403);
    paymentGateway();
    if (process.env.CATALOG_MODE !== "database")
      throw new PaymentError("not_configured");
    const body = z
      .object({
        ...pricingFields,
        key: z.uuid(),
        compatible: z.literal(true),
        paymentMethod:z.enum(['card','sbp']).optional(),
        marketing:z.boolean().optional(),
      })
      .strict()
      .refine(data => !(data.bonusPoints || data.couponCode?.trim()) || data.expectedTotalMinor !== undefined, { message: 'Сначала рассчитайте скидку.' })
      .safeParse(await readAuthJson(request));
    if (!body.success)
      return jsonPrivate(
        { message: "Проверьте тариф, email и совместимость устройства." },
        400,
      );
    const { access } = await buyerAccess();
    if (!access.userId && !access.guestSessionId)
      throw new CheckoutError("unauthorized");
    const order = await createOrder(getDb(), access, body.data);
    return jsonPrivate(
      { orderId: order.id, orderUrl: `/orders/${order.id}` },
      201,
    );
  } catch (error) {
    return checkoutFailure(error);
  }
}
