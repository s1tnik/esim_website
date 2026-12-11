import type { PrismaClient } from "@/generated/prisma/client";
// Explicit allowlist: no supplier costs, credentials or supplier device identifiers in buyer responses.
export const orderSelect = {
  id: true,
  status: true,
  totalMinor: true,
  currency: true,
  createdAt: true,
  items: {
    orderBy: { position: "asc" as const },
    select: {
      id: true,
      esim: { select: { id: true } },
      refundedAt: true,
      refundItems: { select: { status: true, refund: { select: { status: true } } } },
      planName: true,
      durationDays: true,
      dataAllowanceMb: true,
      isDaily: true,
      unitPriceMinor: true,
      cashPaidMinor: true, couponDiscountMinor: true, bonusSpentPoints: true, bonusEarnedPoints: true,
    },
  },
} as const;
export function serializeOrder(row: Awaited<ReturnType<typeof ownedOrderRow>>) {
  if (!row) return null;
  return {
    id: row.id,
    status: row.status,
    totalMinor: row.totalMinor,
    currency: row.currency,
    createdAt: row.createdAt.toISOString(),
    items: row.items.map(({ refundItems, ...item }) => ({
      ...item,
      esim: refundItems.some(row => row.status === 'RESERVED') || item.refundedAt ? null : item.esim,
      refundStatus: refundItems.find(row => row.status === 'RESERVED')?.refund.status ?? (item.refundedAt ? 'SUCCEEDED' : null),
      refundedAt: item.refundedAt?.toISOString() ?? null,
      dataAllowanceMb: item.dataAllowanceMb?.toString() ?? null,
    })),
  };
}
function ownedOrderRow(db: PrismaClient, userId: string, id: string) {
  return db.order.findFirst({ where: { id, userId }, select: orderSelect });
}
export async function ownedOrder(db: PrismaClient, userId: string, id: string) {
  return serializeOrder(await ownedOrderRow(db, userId, id));
}
export async function ownedOrders(db: PrismaClient, userId: string) {
  const rows = await db.order.findMany({
    where: { userId },
    select: orderSelect,
    orderBy: { createdAt: "desc" },
    take: 50,
  });
  return rows.map((row) => serializeOrder(row)!);
}
