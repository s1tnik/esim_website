import 'server-only';
import { Prisma, type PrismaClient } from '@/generated/prisma/client';
import { activeClaimStatuses } from '@/lib/refund-claims/constants';
import { financeItems } from './items';
import { financeFilters, FinanceError } from './filters';
type Summary = { provider: string; currency: string; payments: bigint; orders: bigint; refunds: bigint; received: bigint; returned: bigint };
type Event = { id: string; orderId: string; kind: string; provider: string; currency: string; amount: number; occurredAt: Date };
export async function financeReport(db: PrismaClient, actorId: string, raw: Record<string, string | undefined>, output: 'page' | 'export' = 'page') {
  const filters = financeFilters(raw), limit = output === 'export' ? 5000 : 50, offset = output === 'export' ? 0 : (filters.page - 1) * 50;
  return db.$transaction(async tx => {
    await tx.$executeRaw`SET TRANSACTION READ ONLY`;
    await tx.$executeRaw`SET LOCAL statement_timeout = '5000ms'`;
    if ((await tx.user.findUnique({ where: { id: actorId }, select: { role: true } }))?.role !== 'ADMIN') throw new FinanceError('forbidden');
    // No item join in the cash stream: a multi-unit order must not multiply its payment/refund.
    const base = Prisma.sql`
      WITH eligible AS (
        SELECT p.* FROM "Payment" p JOIN "Order" o ON o.id = p."orderId"
        WHERE o.channel = 'WEBSITE' AND o."paidAt" IS NOT NULL AND p."testMode" = ${filters.testMode}
          AND p.status IN ('SUCCEEDED', 'REFUNDED') AND p."verifiedAt" IS NOT NULL AND p."providerPaymentId" IS NOT NULL
          AND p."amountMinor" = o."totalMinor" AND p.currency = o.currency
      ), confirmed_refunds AS (
        SELECT r.* FROM "Refund" r JOIN eligible p ON p.id = r."paymentId" AND p."orderId" = r."orderId"
          AND p.provider = r.provider AND p."providerAccountId" = r."providerAccountId" AND p."testMode" = r."testMode" AND p.currency = r.currency
        WHERE r.status = 'SUCCEEDED' AND r."verifiedAt" IS NOT NULL AND r."providerRefundId" IS NOT NULL
      ), cash_events AS (
        SELECT p.id, p."orderId", 'PAYMENT'::text AS kind, p.provider, p.currency, p."amountMinor" AS amount, p."verifiedAt" AS "occurredAt" FROM eligible p
        UNION ALL
        SELECT r.id, r."orderId", 'REFUND'::text, r.provider, r.currency, r."amountMinor", r."verifiedAt" FROM confirmed_refunds r
      ), period AS (
        SELECT * FROM cash_events WHERE "occurredAt" >= ${filters.fromDate} AND "occurredAt" < ${filters.endDate}
      )`;
    const summary = await tx.$queryRaw<Summary[]>(Prisma.sql`${base}
      SELECT provider, currency, count(*) FILTER (WHERE kind = 'PAYMENT') AS payments,
        count(DISTINCT "orderId") FILTER (WHERE kind = 'PAYMENT') AS orders, count(*) FILTER (WHERE kind = 'REFUND') AS refunds,
        coalesce(sum(amount) FILTER (WHERE kind = 'PAYMENT'), 0)::bigint AS received,
        coalesce(sum(amount) FILTER (WHERE kind = 'REFUND'), 0)::bigint AS returned
      FROM period GROUP BY provider, currency ORDER BY currency, provider`);
    const events = await tx.$queryRaw<Event[]>(Prisma.sql`${base}
      SELECT * FROM period ORDER BY "occurredAt" DESC, kind, id LIMIT ${limit + 1} OFFSET ${offset}`);
    if (output === 'export' && events.length > limit) throw new FinanceError('export_limit');
    const bonuses = await tx.$queryRaw<{ kind: string; points: bigint; entries: bigint }[]>(Prisma.sql`${base}
      SELECT e.kind, sum(e.points)::bigint AS points, count(*) AS entries FROM "BonusEntry" e
      JOIN "BonusLot" l ON l.id = e."lotId" JOIN "OrderItem" i ON i.id = l."orderItemId"
      WHERE e."createdAt" >= ${filters.fromDate} AND e."createdAt" < ${filters.endDate}
        AND EXISTS (SELECT 1 FROM eligible p WHERE p."orderId" = i."orderId" AND p.currency = 'RUB')
      GROUP BY e.kind ORDER BY e.kind`);
    const adjustments = await tx.$queryRaw<{ currency: string; spent: bigint; discount: bigint }[]>(Prisma.sql`${base}
      SELECT o.currency, sum(i."bonusSpentPoints")::bigint AS spent, sum(i."couponDiscountMinor")::bigint AS discount
      FROM "OrderItem" i JOIN "Order" o ON o.id = i."orderId"
      WHERE EXISTS (SELECT 1 FROM eligible p WHERE p."orderId" = o.id AND p."verifiedAt" >= ${filters.fromDate} AND p."verifiedAt" < ${filters.endDate})
      GROUP BY o.currency ORDER BY o.currency`);
    // Current reconciliation, deliberately not dated by the report interval: old refunds may lack a journal date.
    const reconciliation = await tx.$queryRaw<{ provider: string; currency: string; payments: bigint; difference: bigint }[]>(Prisma.sql`${base}
      SELECT provider, currency, count(*) AS payments, sum(abs(difference))::bigint AS difference FROM (
        SELECT p.provider, p.currency, p."refundedMinor"::bigint - coalesce((SELECT sum(r."amountMinor") FROM confirmed_refunds r WHERE r."paymentId" = p.id), 0)::bigint AS difference FROM eligible p
      ) checks WHERE difference <> 0 GROUP BY provider, currency ORDER BY currency, provider`);
    const invalid = await tx.$queryRaw<{ count: bigint }[]>(Prisma.sql`
      SELECT count(*) AS count FROM "Refund" r JOIN "Payment" p ON p.id = r."paymentId" JOIN "Order" o ON o.id = p."orderId"
      WHERE o.channel = 'WEBSITE' AND p."testMode" = ${filters.testMode} AND r.status = 'SUCCEEDED'
        AND (r."verifiedAt" IS NULL OR r."providerRefundId" IS NULL OR r."orderId" <> p."orderId" OR r.provider <> p.provider OR r."providerAccountId" <> p."providerAccountId" OR r."testMode" <> p."testMode" OR r.currency <> p.currency)`);
    const items = await financeItems(tx, base, filters, output === 'export');
    const customerBonuses = await tx.$queryRaw<{ available: string; pending: string; frozen: string; debt: string }[]>(Prisma.sql`${base},
      bonus_balances AS (
        SELECT l.remaining, d.owed, CASE
          WHEN l."canceledAt" IS NOT NULL OR l."expiresAt" <= now() THEN NULL
          WHEN l."frozenAt" IS NOT NULL OR rc.status::text IN (${Prisma.join(activeClaimStatuses)}) THEN 'frozen'
          WHEN l."availableAt" > now() THEN 'pending'
          WHEN e.id IS NULL AND o.status <> 'DELIVERED' THEN 'frozen'
          ELSE 'available'
        END AS bucket
        FROM "BonusLot" l JOIN "OrderItem" i ON i.id = l."orderItemId"
        JOIN "Order" o ON o.id = i."orderId"
        LEFT JOIN "BonusDebt" d ON d."lotId" = l.id
        LEFT JOIN "RefundClaim" rc ON rc."orderItemId" = i.id
        LEFT JOIN "Esim" e ON e."orderItemId" = i.id
        WHERE o."userId" IS NOT NULL
          AND EXISTS (SELECT 1 FROM eligible p WHERE p."orderId" = o.id AND p.currency = 'RUB')
      )
      SELECT coalesce(sum(remaining) FILTER (WHERE bucket = 'available'), 0)::text AS available,
        coalesce(sum(remaining) FILTER (WHERE bucket = 'pending'), 0)::text AS pending,
        coalesce(sum(remaining) FILTER (WHERE bucket = 'frozen'), 0)::text AS frozen,
        coalesce(sum(owed), 0)::text AS debt FROM bonus_balances`);
    return {
      items, customerBonuses: customerBonuses[0],
      filters: { from: filters.from, to: filters.to, mode: filters.mode, page: filters.page, timezone: 'UTC' }, generatedAt: new Date().toISOString(),
      summary: summary.map(row => ({ provider: row.provider, currency: row.currency, payments: String(row.payments), orders: String(row.orders), refunds: String(row.refunds), receivedMinor: String(row.received), returnedMinor: String(row.returned), netMinor: String(row.received - row.returned) })),
      bonuses: bonuses.map(row => ({ kind: row.kind, points: String(row.points), entries: String(row.entries) })),
      purchaseAdjustments: adjustments.map(row => ({ currency: row.currency, spentPoints: String(row.spent), couponDiscountMinor: String(row.discount) })),
      reconciliation: reconciliation.map(row => ({ provider: row.provider, currency: row.currency, payments: String(row.payments), differenceMinor: String(row.difference) })), invalidConfirmedRefunds: String(invalid[0].count),
      events: events.slice(0, limit).map(row => ({ id: row.id, orderId: row.orderId, kind: row.kind, provider: row.provider, currency: row.currency, amountMinor: String(row.amount), occurredAt: row.occurredAt.toISOString() })), hasNext: events.length > limit,
      costsKnown: false as const,
    };
  }, { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead, timeout: 15000 });
}
export type FinanceReport = Awaited<ReturnType<typeof financeReport>>;
