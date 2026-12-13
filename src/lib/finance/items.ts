import { Prisma } from '@/generated/prisma/client';
import type { financeFilters } from './filters';
import { FinanceError } from './filters';

type ItemEvent = {
  eventId: string;
  itemId: string;
  orderId: string;
  planId: string;
  planName: string;
  countries: string | null;
  allowanceMb: string | null;
  durationDays: number;
  isDaily: boolean;
  kind: 'PURCHASE' | 'REFUND';
  paidAt: Date;
  amountMinor: string;
  paymentMethod: string | null;
  procurementMinor: string | null;
  compensationMinor: string | null;
};
type ItemTotals = {
  planId: string | null;
  planName: string | null;
  sold: string;
  refunded: string;
  salesMinor: string;
  refundsMinor: string;
  procurementMinor: string | null;
  missingProcurement: string;
};

export async function financeItems(
  tx: Prisma.TransactionClient,
  base: Prisma.Sql,
  filters: ReturnType<typeof financeFilters>,
  exportItems: boolean,
) {
  const events = Prisma.sql`${base},
    item_events AS (
      SELECT p.id AS "eventId", i.id AS "itemId", 'PURCHASE'::text AS kind,
        coalesce(i."cashPaidMinor", i."unitPriceMinor") AS amount, o."paidAt" AS at,
        o."paidAt", o."pricingSnapshot"->>'paymentMethod' AS "paymentMethod"
      FROM eligible p JOIN "Order" o ON o.id = p."orderId"
      JOIN "OrderItem" i ON i."orderId" = o.id
      WHERE p.currency = 'RUB' AND o."paidAt" >= ${filters.fromDate} AND o."paidAt" < ${filters.endDate}
      UNION ALL
      SELECT r.id, i.id, 'REFUND'::text, ri."cashMinor", r."verifiedAt",
        o."paidAt", o."pricingSnapshot"->>'paymentMethod'
      FROM confirmed_refunds r JOIN "RefundItem" ri ON ri."refundId" = r.id
      JOIN "OrderItem" i ON i.id = ri."orderItemId" AND i."orderId" = r."orderId"
      JOIN "Order" o ON o.id = i."orderId"
      WHERE ri.status = 'REFUNDED' AND r.currency = 'RUB'
        AND r."verifiedAt" >= ${filters.fromDate} AND r."verifiedAt" < ${filters.endDate}
    ), costs AS (
      SELECT s."orderItemId",
        CASE WHEN count(*) FILTER (WHERE l.kind = 'PURCHASE') > 0
          AND count(*) FILTER (WHERE l.kind = 'PURCHASE' AND l."rubCostMinor" IS NULL) = 0
          THEN sum(l."rubCostMinor") FILTER (WHERE l.kind = 'PURCHASE') END AS procurement,
        CASE WHEN count(*) FILTER (WHERE l.kind = 'COMPENSATION' AND l."rubCostMinor" IS NULL) = 0
          THEN sum(l."rubCostMinor") FILTER (WHERE l.kind = 'COMPENSATION') END AS compensation
      FROM "SupplierOperation" s JOIN "SupplierLedgerEntry" l ON l."operationId" = s.id
      WHERE l.kind IN ('PURCHASE', 'COMPENSATION')
        AND s."orderItemId" IN (SELECT "itemId" FROM item_events)
      GROUP BY s."orderItemId"
    ), details AS (
      SELECT e.*, i."orderId", i."planId", i."planName", i."durationDays", i."isDaily",
        i."dataAllowanceMb"::text AS "allowanceMb",
        (SELECT string_agg(c->>'name', ', ' ORDER BY ord)
          FROM jsonb_array_elements(CASE WHEN jsonb_typeof(i."tariffSnapshot"->'coverages') = 'array'
            THEN i."tariffSnapshot"->'coverages' ELSE '[]'::jsonb END) WITH ORDINALITY AS countries(c, ord)) AS countries,
        c.procurement, c.compensation
      FROM item_events e JOIN "OrderItem" i ON i.id = e."itemId"
      LEFT JOIN costs c ON c."orderItemId" = e."itemId"
    )`;
  const totals = await tx.$queryRaw<ItemTotals[]>(Prisma.sql`${events}
    SELECT "planId", max("planName") AS "planName",
      (count(*) FILTER (WHERE kind = 'PURCHASE'))::text AS sold,
      (count(DISTINCT "itemId") FILTER (WHERE kind = 'REFUND'))::text AS refunded,
      coalesce(sum(amount) FILTER (WHERE kind = 'PURCHASE'), 0)::text AS "salesMinor",
      coalesce(sum(amount) FILTER (WHERE kind = 'REFUND'), 0)::text AS "refundsMinor",
      (sum(procurement) FILTER (WHERE kind = 'PURCHASE'))::text AS "procurementMinor",
      (count(*) FILTER (WHERE kind = 'PURCHASE' AND procurement IS NULL))::text AS "missingProcurement"
    FROM details GROUP BY GROUPING SETS (("planId"), ())
    ORDER BY "planId" NULLS FIRST`);

  const rows = exportItems ? await tx.$queryRaw<ItemEvent[]>(Prisma.sql`${events}
    SELECT "eventId", "itemId", "orderId", "planId", "planName", countries, "allowanceMb",
      "durationDays", "isDaily", kind, "paidAt", "paymentMethod", amount::text AS "amountMinor",
      procurement::text AS "procurementMinor", compensation::text AS "compensationMinor"
    FROM details ORDER BY at DESC, "eventId", "itemId" LIMIT 5001`) : [];
  if (rows.length > 5000) throw new FinanceError('export_limit');

  return { totals, rows: rows.map(row => ({ ...row, paidAt: row.paidAt.toISOString() })) };
}
