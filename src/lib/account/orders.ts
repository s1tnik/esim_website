import { z } from "zod";
import { activeClaimStatuses } from "@/lib/refund-claims/constants";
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
    select: { ...orderSelect, channel: true, externalOrderId: true, paidAt: true },
    orderBy: { createdAt: "desc" },
    take: 50,
  });
  return rows.map((row) => ({
    ...serializeOrder(row)!,
    channel: row.channel,
    number: row.externalOrderId ?? row.id.slice(0, 8),
    purchaseDate: (row.paidAt ?? row.createdAt).toISOString(),
  }));
}

const savedPricing = z.object({
  tier: z.object({ name: z.string().min(1), cashbackPercent: z.number().int().min(0).max(100) }).nullish(),
  couponCode: z.string().min(1).nullish(),
});

export async function ownedPurchaseDetails(db: PrismaClient, userId: string, id: string, now = new Date()) {
  const row = await db.order.findFirst({
    where: { id, userId },
    select: {
      ...orderSelect,
      channel: true,
      externalOrderId: true,
      paidAt: true,
      pricingSnapshot: true,
      items: {
        ...orderSelect.items,
        select: {
          ...orderSelect.items.select,
          refundItems: {
            select: {
              status: true,
              cashMinor: true,
              refund: { select: { status: true, verifiedAt: true, providerRefundId: true } },
            },
          },
          refundClaim: { select: { status: true, cashMinor: true } },
          bonusUses: { where: { restored: { gt: 0 } }, select: { restored: true, lot: { select: { expiresAt: true } } } },
          bonusLot: {
            select: {
              amount: true, availableAt: true, expiresAt: true, canceledAt: true, frozenAt: true,
              entries: { where: { kind: { in: ["ANNUL", "DEBT"] } }, select: { kind: true, points: true } },
            },
          },
        },
      },
    },
  });
  if (!row) return null;
  const snapshot = savedPricing.safeParse(row.pricingSnapshot);
  const items = row.items.map((item) => {
    const lot = item.bonusLot;
    const frozen = lot?.frozenAt || (item.refundClaim && activeClaimStatuses.includes(item.refundClaim.status));
    const refunds = item.refundItems.filter(({ status, refund }) =>
      status === "REFUNDED" && refund.status === "SUCCEEDED" && refund.verifiedAt && refund.providerRefundId,
    );
    const returnedCash = refunds.length ? refunds.reduce((total, refund) => total + refund.cashMinor, 0)
      : item.refundClaim?.status === "COMPLETED" && item.refundClaim.cashMinor === 0 ? 0 : null;
    const returnedAt = item.refundedAt;
    return {
      id: item.id,
      name: item.planName,
      durationDays: item.durationDays,
      isDaily: item.isDaily,
      esimId: !returnedAt && !item.refundItems.some(({ status }) => status === "RESERVED") ? item.esim?.id : null,
      unitPriceMinor: item.unitPriceMinor,
      couponDiscountMinor: item.couponDiscountMinor,
      bonusSpentPoints: item.bonusSpentPoints,
      cashMinor: item.cashPaidMinor ?? item.unitPriceMinor,
      bonus: lot ? {
        points: lot.amount,
        availableAt: lot.availableAt.toISOString(),
        status: lot.canceledAt ? "canceled" : lot.expiresAt <= now ? "expired"
          : frozen ? "frozen" : lot.availableAt > now ? "pending"
          : !item.esim && row.status !== "DELIVERED" ? "frozen" : "earned",
      } : null,
      refund: returnedAt ? {
        at: returnedAt.toISOString(),
        cashMinor: returnedCash,
        restoredPoints: item.bonusUses.reduce((total, use) => total + use.restored, 0),
        expiredRestoredPoints: item.bonusUses.reduce((total, use) => total + (use.lot.expiresAt <= returnedAt ? use.restored : 0), 0),
        annulledPoints: lot?.entries.reduce((total, entry) => total + (entry.kind === "ANNUL" ? -entry.points : entry.points), 0) ?? 0,
      } : null,
    };
  });

  return {
    id: row.id,
    number: row.externalOrderId ?? row.id.slice(0, 8),
    date: (row.paidAt ?? row.createdAt).toISOString(),
    paid: row.paidAt !== null,
    channel: row.channel,
    status: row.status,
    currency: row.currency,
    totalMinor: row.totalMinor,
    pricing: snapshot.success ? snapshot.data : null,
    items,
  };
}
