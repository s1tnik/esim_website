import type { PrismaClient } from "@/generated/prisma/client";
import { orderSelect, serializeOrder } from "@/lib/account/orders";
import { orderAccessWhere, type BuyerAccess } from "./access";
export async function receiptOrder(
  db: PrismaClient,
  access: BuyerAccess,
  id: string,
) {
  const row = await db.order.findFirst({
    where: { id, ...orderAccessWhere(access) },
    select: {
      ...orderSelect,
      buyerEmail: true,
      _count: { select: { payments: true } },
      payments: {
        take: 1,
        orderBy: { createdAt: "desc" },
        select: { testMode: true, status: true },
      },
    },
  });
  if (!row) return null;
  const serialized = serializeOrder(row)!;
  // Return an explicit receipt DTO; never expose payment request bodies or confirmation secrets.
  return {
    id: serialized.id,
    status: serialized.status,
    totalMinor: serialized.totalMinor,
    currency: serialized.currency,
    createdAt: serialized.createdAt,
    items: serialized.items,
    buyerEmail: row.buyerEmail,
    canCancel: row.status === 'PENDING_PAYMENT' && row._count.payments === 0,
    testMode: row.payments[0]?.testMode ?? true,
  };
}
