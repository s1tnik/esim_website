import type { PrismaClient, Prisma } from '../../generated/prisma/client';
import { parseTsimCatalogPage } from './catalog';
import geography from '@/data/countries.json' with { type: 'json' };
import { countryName } from '@/lib/destinations/countries';
const continents: Record<string,string> = { EU:'Европа', AS:'Азия', AF:'Африка', NA:'Америка', SA:'Америка', OC:'Океания', AN:'Антарктида' };

// A page never deactivates omitted SKUs and never edits already-curated LETO conditions or prices.
export async function applyTsimCatalogPage(tx: Prisma.TransactionClient, raw: unknown, syncId: string | null = null) {
  const page = parseTsimCatalogPage(raw);
  if (!page.data.length) return { imported: 0, page: page.current_page, total: page.total, published: 0 };
  const rows = page.data.map(plan => ({
    supplierPlanId: plan.channel_dataplan_id, name: plan.channel_dataplan_name,
    supplierName: plan.channel_dataplan_name,
    supplierSnapshot: JSON.parse(JSON.stringify(plan)) as Prisma.InputJsonValue,
    durationDays: plan.day,
    dataAllowanceMb: Number(plan.data_allowance) > 0 ? plan.data_allowance : null,
    isDaily: plan.is_daily,
    highSpeedDailyMb: plan.day_data_allowance && Number(plan.day_data_allowance) > 0 ? plan.day_data_allowance : null,
    canQueryUsage: plan.can_query, supportsTopup: plan.topup_support,
    scheduledActivation: plan.scheduled_activation, supplierTimeZone: plan.time_zone,
    supplierActive: plan.status === '1', costAmount: plan.price, costCurrency: plan.currency,
  }));
  const countryCodes = [...new Set(page.data.flatMap(plan => plan.coverages.map(coverage => coverage.country_code)))];
  const countries = countryCodes.map(code => ({ code, nameRu: countryName(code), region: continents[geography.find(country => country.code === code)?.continent ?? ''] ?? 'Другие' }));
  await tx.country.createMany({ data: countries, skipDuplicates: true });
  await tx.$executeRaw`UPDATE "Country" c SET region=r.region FROM jsonb_to_recordset(${JSON.stringify(countries)}::jsonb) AS r(code text,region text) WHERE c.code=r.code AND c.region='Другие' AND r.region<>'Другие'`;
  await tx.plan.createMany({ data: rows.map(row => ({ ...row, supplier: 'tsim', published: false, lastSyncedAt: new Date(), costRevision: 1, costReviewedRevision: 1 })), skipDuplicates: true });
  const payload = JSON.stringify(rows);
  // Immutable cost changes are captured before updating the current snapshot.
  await tx.$executeRaw`
    INSERT INTO "SupplierCostChange" (id,"planId","syncId",revision,"previousAmount","previousCurrency",amount,currency)
    SELECT gen_random_uuid(),p.id,${syncId}::uuid,p."costRevision"+1,p."costAmount",p."costCurrency",r."costAmount",r."costCurrency"
    FROM "Plan" p JOIN jsonb_to_recordset(${payload}::jsonb) AS r("supplierPlanId" text,"costAmount" numeric,"costCurrency" text)
      ON p.supplier='tsim' AND p."supplierPlanId"=r."supplierPlanId"
    WHERE p."costAmount" IS DISTINCT FROM r."costAmount" OR p."costCurrency" IS DISTINCT FROM r."costCurrency"
  `;
  await tx.$executeRaw`
    UPDATE "Plan" AS p SET
      "supplierName"=r.name,"supplierSnapshot"=r."supplierSnapshot",
      "canQueryUsage"=r."canQueryUsage","supportsTopup"=r."supportsTopup",
      "scheduledActivation"=r."scheduledActivation","supplierTimeZone"=r."supplierTimeZone",
      "supplierActive"=r."supplierActive",
      "costRevision"=p."costRevision"+CASE WHEN p."costAmount" IS DISTINCT FROM r."costAmount" OR p."costCurrency" IS DISTINCT FROM r."costCurrency" THEN 1 ELSE 0 END,
      "costAmount"=r."costAmount","costCurrency"=r."costCurrency","lastSyncedAt"=NOW(),"updatedAt"=NOW()
    FROM jsonb_to_recordset(${payload}::jsonb) AS r(
      "supplierPlanId" text,name text,"supplierSnapshot" jsonb,"canQueryUsage" boolean,
      "supportsTopup" boolean,"scheduledActivation" boolean,"supplierTimeZone" text,
      "supplierActive" boolean,"costAmount" numeric,"costCurrency" text
    ) WHERE p.supplier='tsim' AND p."supplierPlanId"=r."supplierPlanId"
  `;
  // Existing published/curated coverages remain controlled by the retail workbook.
  const saved = await tx.plan.findMany({ where: { supplier: 'tsim', supplierPlanId: { in: rows.map(row => row.supplierPlanId) }, letoCode: null, published: false }, select: { id: true, supplierPlanId: true, coverages: { select: { countryCode: true, operators: true } } } });
  const byId = new Map(saved.map(plan => [plan.supplierPlanId, plan]));
  const coverageRows = page.data.flatMap(plan => {
    const existing = byId.get(plan.channel_dataplan_id); if (!existing) return [];
    return plan.coverages.map(coverage => ({ planId: existing.id, countryCode: coverage.country_code, operators: existing.coverages.find(old => old.countryCode === coverage.country_code)?.operators ?? [] }));
  });
  await tx.planCoverage.deleteMany({ where: { planId: { in: saved.map(plan => plan.id) } } });
  if (coverageRows.length) await tx.planCoverage.createMany({ data: coverageRows });
  return { imported: rows.length, page: page.current_page, total: page.total, published: 0 };
}
export async function importTsimCatalogPage(db: PrismaClient, raw: unknown) {
  parseTsimCatalogPage(raw);
  return db.$transaction(async tx => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(814372904)`;
    return applyTsimCatalogPage(tx, raw);
  }, { timeout: 60_000 });
}
export function validateTsimSnapshot(rawPages: unknown[]) {
  if (!rawPages.length) throw new Error('EMPTY_SUPPLIER_SNAPSHOT');
  const pages = rawPages.map(parseTsimCatalogPage), first = pages[0];
  if (!first.total || first.total > 50000 || first.last_page !== pages.length) throw new Error('INCOMPLETE_SUPPLIER_SNAPSHOT');
  if (pages.some((page, index) => page.current_page !== index + 1 || page.total !== first.total || page.per_page !== first.per_page || page.data.length !== Math.min(page.per_page, page.total - (page.current_page - 1) * page.per_page))) throw new Error('INCOMPLETE_SUPPLIER_SNAPSHOT');
  const ids = pages.flatMap(page => page.data.map(plan => plan.channel_dataplan_id));
  if (ids.length !== first.total || new Set(ids).size !== ids.length) throw new Error('INCOMPLETE_SUPPLIER_SNAPSHOT');
  return pages;
}
export async function importTsimCatalogSnapshot(db: PrismaClient, rawPages: unknown[]) {
  const pages = validateTsimSnapshot(rawPages);
  return db.$transaction(async tx => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(814372904)`;
    for (const raw of rawPages) await applyTsimCatalogPage(tx, raw);
    await tx.auditLog.create({ data: { action: 'supplier.catalog.snapshot-import', entityType: 'Supplier', entityId: 'tsim' } });
    return { imported: pages[0].total, pages: pages.length, published: 0 };
  }, { timeout: 240_000, maxWait: 30_000 });
}
