import { z } from "zod";
import { currentUser, jsonPrivate } from "@/lib/auth/http";
import { getDb } from "@/lib/db/client";
import { ownedOrder } from "@/lib/account/orders";
export async function GET(
  _request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const user = await currentUser();
    if (!user) return jsonPrivate({ code: "UNAUTHORIZED" }, 401);
    const { id } = await params;
    if (!z.uuid().safeParse(id).success)
      return jsonPrivate({ code: "NOT_FOUND" }, 404);
    const order = await ownedOrder(getDb(), user.id, id);
    return order
      ? jsonPrivate({ order })
      : jsonPrivate({ code: "NOT_FOUND" }, 404);
  } catch {
    return jsonPrivate({ code: "SERVICE_UNAVAILABLE" }, 503);
  }
}
