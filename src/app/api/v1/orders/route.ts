import { currentUser, jsonPrivate } from "@/lib/auth/http";
import { getDb } from "@/lib/db/client";
import { ownedOrders } from "@/lib/account/orders";
export async function GET() {
  try {
    const user = await currentUser();
    if (!user) return jsonPrivate({ code: "UNAUTHORIZED" }, 401);
    return jsonPrivate({ items: await ownedOrders(getDb(), user.id) });
  } catch {
    return jsonPrivate({ code: "SERVICE_UNAVAILABLE" }, 503);
  }
}
