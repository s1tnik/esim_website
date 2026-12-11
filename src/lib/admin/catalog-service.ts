import { createHash } from 'node:crypto';
import type { PrismaClient, Prisma } from '@/generated/prisma/client';
import { CatalogError, readRetailWorkbook, type RetailRow } from './catalog-workbook';
import { countryName } from '@/lib/destinations/countries';
import geography from '@/data/countries.json' with { type: 'json' };
const latest = (tx: Prisma.TransactionClient) => tx.catalogVersion.findFirst({ where: { status: 'PUBLISHED' }, orderBy: [{ publishedAt: 'desc' }, { id: 'desc' }], select: { id: true, publishedAt: true } });
const json = (value: unknown) => JSON.parse(JSON.stringify(value)) as Prisma.InputJsonValue;
async function owner(tx: Prisma.TransactionClient, actorId: string) {
  if ((await tx.user.findUnique({ where: { id: actorId }, select: { role: true } }))?.role !== 'ADMIN') throw new CatalogError('Нет доступа к изменению прайса.');
}
function planFields(row: RetailRow) {
  return { letoCode: row.letoCode, supplier: row.supplier, supplierPlanId: row.supplierPlanId, name: row.name, description: row.description, durationDays: row.durationDays, dataAllowanceMb: row.dataAllowanceMb, isDaily: row.isDaily, unlimited: row.unlimited, published: row.published, networkTypes: row.networkTypes, activationWindowDays: row.activationWindowDays, hotspotAllowed: row.hotspotAllowed, highSpeedDailyMb: row.highSpeedDailyMb, throttledSpeedValue: row.throttledSpeedValue, throttledSpeedUnit: row.throttledSpeedUnit };
}
const include = { prices: { where: { currency: 'RUB' }, orderBy: [{ active: 'desc' }, { createdAt: 'desc' }], take: 1, select: { amountMinor: true } }, coverages: { select: { countryCode: true, operators: true } } } satisfies Prisma.PlanInclude;
type Stored = Prisma.PlanGetPayload<{ include: typeof include }>;
function same(a: RetailRow, b: RetailRow) {
  const canonical = (row: RetailRow) => JSON.stringify(Object.fromEntries(Object.entries({ ...row, networkTypes: [...row.networkTypes].sort(), coverages: row.coverages.map(c => ({ code: c.code, operators: [...c.operators].sort() })).sort((x, y) => x.code.localeCompare(y.code)) }).sort(([a], [b]) => a.localeCompare(b))));
  return canonical(a) === canonical(b);
}
function asRetail(plan: Stored): RetailRow {
  return { letoCode: plan.letoCode ?? '', supplier: plan.supplier, supplierPlanId: plan.supplierPlanId, name: plan.name, description: plan.description, durationDays: plan.durationDays, dataAllowanceMb: plan.dataAllowanceMb?.toString() ?? null, isDaily: plan.isDaily, unlimited: plan.unlimited, amountMinor: plan.prices[0]?.amountMinor ?? 0, published: plan.published, networkTypes: plan.networkTypes, activationWindowDays: plan.activationWindowDays, hotspotAllowed: plan.hotspotAllowed, highSpeedDailyMb: plan.highSpeedDailyMb?.toString() ?? null, throttledSpeedValue: plan.throttledSpeedValue?.toString() ?? null, throttledSpeedUnit: plan.throttledSpeedUnit, coverages: plan.coverages.map(c => ({ code: c.countryCode, operators: c.operators })) };
}
async function matchPlan(tx: Prisma.TransactionClient, row: RetailRow) {
  const byCode = await tx.plan.findUnique({ where: { letoCode: row.letoCode }, include });
  const bySku = await tx.plan.findUnique({ where: { supplier_supplierPlanId: { supplier: row.supplier, supplierPlanId: row.supplierPlanId } }, include });
  if (byCode && (byCode.supplier !== row.supplier || byCode.supplierPlanId !== row.supplierPlanId)) throw new CatalogError(`Код ${row.letoCode}: нельзя заменить поставщика или SKU существующего тарифа. Создайте новый код LETO.`);
  if ((byCode && bySku && byCode.id !== bySku.id) || (bySku?.letoCode && bySku.letoCode !== row.letoCode)) throw new CatalogError(`Код ${row.letoCode}: код поставщика связан с другим тарифом.`);
  return byCode ?? bySku;
}
export async function stageCatalog(db: PrismaClient, actorId: string, buffer: Buffer, filename: string) {
  const rows = await readRetailWorkbook(buffer);
  const checksum = createHash('sha256').update(buffer).digest('hex');
  return db.$transaction(async tx => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(814372904)`;
    await owner(tx, actorId);
    const baseVersionId = (await latest(tx))?.id ?? null;
    const changes = [];
    for (const row of rows) {
      const previous = await matchPlan(tx, row);
      changes.push({ code: row.letoCode, name: row.name, action: !previous ? 'Добавить' : same(asRetail(previous), row) ? 'Без изменений' : !row.published && previous.published ? 'Снять с продажи' : 'Обновить', previousPriceMinor: previous?.prices[0]?.amountMinor ?? null, priceMinor: row.amountMinor, supplierAvailable: previous?.supplierActive ?? false });
    }
    const version = await tx.catalogVersion.create({ data: { actorId, checksum, filename: filename.slice(0, 200), baseVersionId, rows: json(rows) }, select: { id: true } });
    return { versionId: version.id, changes };
  }, { timeout: 60_000 });
}
const continents: Record<string, string> = { EU: 'Европа', AS: 'Азия', AF: 'Африка', NA: 'Америка', SA: 'Америка', OC: 'Океания', AN: 'Антарктида' };
async function saveCoverages(tx: Prisma.TransactionClient, planId: string, row: RetailRow) {
  for (const coverage of row.coverages) {
    const country = geography.find(c => c.code === coverage.code);
    if (!country) throw new CatalogError(`Неизвестная страна ${coverage.code}.`);
    await tx.country.upsert({ where: { code: coverage.code }, create: { code: coverage.code, nameRu: countryName(coverage.code), region: continents[country.continent] ?? 'Другие' }, update: {} });
  }
  await tx.planCoverage.deleteMany({ where: { planId } });
  await tx.planCoverage.createMany({ data: row.coverages.map(c => ({ planId, countryCode: c.code, operators: c.operators })) });
}
async function replacePrice(tx: Prisma.TransactionClient, planId: string, amountMinor: number, active: boolean) {
  await tx.price.updateMany({ where: { planId, active: true, currency: 'RUB' }, data: { active: false } });
  if (amountMinor > 0) await tx.price.create({ data: { planId, amountMinor, currency: 'RUB', active } });
}
export async function publishCatalog(db: PrismaClient, actorId: string, versionId: string) {
  return db.$transaction(async tx => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(814372904)`;
    await owner(tx, actorId);
    const version = await tx.catalogVersion.findUnique({ where: { id: versionId } });
    if (!version) throw new CatalogError('Версия не найдена.');
    if (version.status === 'PUBLISHED') return { versionId }; // Safe replay of a completed publication.
    const head = await latest(tx);
    if (version.status !== 'STAGED' || version.baseVersionId !== (head?.id ?? null)) throw new CatalogError('Каталог изменился. Загрузите файл заново и проверьте сравнение.');
    const rows = version.rows as unknown as RetailRow[], undo: { planId: string; before: RetailRow | null }[] = [];
    for (const row of rows) {
      const previous = await matchPlan(tx, row);
      if (previous && same(asRetail(previous), row)) continue;
      const plan = previous ? await tx.plan.update({ where: { id: previous.id }, data: planFields(row) }) : await tx.plan.create({ data: { ...planFields(row), supplierActive: false, costAmount: null, costCurrency: null } });
      undo.push({ planId: plan.id, before: previous ? asRetail(previous) : null });
      await saveCoverages(tx, plan.id, row);
      // A new price ID invalidates stale checkout screens even when only the conditions changed.
      await replacePrice(tx, plan.id, row.amountMinor, row.published);
    }
    await tx.catalogVersion.update({ where: { id: versionId }, data: { status: 'PUBLISHED', publishedAt: new Date(Math.max(Date.now(), (head?.publishedAt?.getTime() ?? 0) + 1)), undo: json(undo) } });
    await tx.auditLog.create({ data: { actorId, action: 'catalog.published', entityType: 'CatalogVersion', entityId: versionId } });
    return { versionId };
  }, { timeout: 120_000 });
}
export async function rollbackCatalog(db: PrismaClient, actorId: string, versionId: string) {
  return db.$transaction(async tx => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(814372904)`;
    await owner(tx, actorId);
    const version = await tx.catalogVersion.findUnique({ where: { id: versionId } });
    if (!version) throw new CatalogError('Версия не найдена.');
    if (version.status === 'ROLLED_BACK') return { versionId };
    if ((await latest(tx))?.id !== versionId || version.status !== 'PUBLISHED' || !version.undo) throw new CatalogError('Можно откатить только последнюю опубликованную версию.');
    for (const change of version.undo as unknown as { planId: string; before: RetailRow | null }[]) {
      if (change.before) {
        await tx.plan.update({ where: { id: change.planId }, data: { ...planFields(change.before), letoCode: change.before.letoCode || null } });
        await saveCoverages(tx, change.planId, change.before);
        await replacePrice(tx, change.planId, change.before.amountMinor, change.before.published);
      } else {
        await tx.plan.update({ where: { id: change.planId }, data: { published: false } });
        await tx.price.updateMany({ where: { planId: change.planId, active: true }, data: { active: false } });
      }
    }
    await tx.catalogVersion.update({ where: { id: versionId }, data: { status: 'ROLLED_BACK' } });
    await tx.auditLog.create({ data: { actorId, action: 'catalog.rolled_back', entityType: 'CatalogVersion', entityId: versionId } });
    return { versionId };
  }, { timeout: 120_000 });
}
export async function exportRetailRows(db: PrismaClient) {
  return (await db.plan.findMany({ where: { letoCode: { not: null } }, include, orderBy: { letoCode: 'asc' } })).map(asRetail);
}
