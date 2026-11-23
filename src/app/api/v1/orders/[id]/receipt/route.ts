import { z } from "zod";
import { jsonPrivate } from "@/lib/auth/http";
import { buyerAccess, checkoutFailure } from "@/lib/checkout/http";
import { getDb } from "@/lib/db/client";
import { receiptOrder } from "@/lib/checkout/receipt";
export async function GET(
  _request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const { id } = await params;
    if (!z.uuid().safeParse(id).success)
      return jsonPrivate({ code: "NOT_FOUND" }, 404);
    const { access } = await buyerAccess();
    const order = await receiptOrder(getDb(), access, id);
    return order
      ? jsonPrivate({ order })
      : jsonPrivate({ code: "NOT_FOUND" }, 404);
  } catch (error) {
    return checkoutFailure(error);
  }
}
