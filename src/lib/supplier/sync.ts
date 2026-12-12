import { randomUUID } from 'node:crypto';
import type { PrismaClient, Prisma, SupplierCatalogSync } from '@/generated/prisma/client';
import { TsimClient, TsimError } from './tsim';
import { setTimeout as sleep } from 'node:timers/promises';
import { parseTsimCatalogPage, tsimPlanSchema } from './catalog';
import { applyTsimCatalogPage, validateTsimSnapshot } from './import-catalog';
import { TSIM_PRODUCTION_URL, type TsimConfig } from './config';
export class SupplierCatalogError extends Error {
  constructor(readonly kind: 'forbidden' | 'conflict' | 'invalid' | 'unavailable') { super(kind); }
}
export async function readSupplierPage(client: TsimClient, page: number, size: number) {
  for (let attempt=0;;attempt++) {
    try { return await client.listPlans(page,size); }
    catch(error) {
      const temporary = error instanceof TsimError && (error.kind === 'invalid_response' || error.kind === 'transport' && (!error.httpStatus || error.httpStatus >= 500 || error.httpStatus === 429) || error.kind === 'rejected' && error.providerCode === 429);
      if (!temporary || attempt >= 2) throw error;
      await sleep(500 * 2**attempt);
    }
  }
}
export async function supplierOwner(tx: Pick<Prisma.TransactionClient, 'user'>, actorId: string) {
  if ((await tx.user.findUnique({ where: { id: actorId }, select: { role: true } }))?.role !== 'ADMIN') throw new SupplierCatalogError('forbidden');
}
export async function requestSupplierSync(db: PrismaClient, actorId: string, requestKey: string, sourceAccountId: string) {
  return db.$transaction(async tx => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(814372905)`;
    await supplierOwner(tx, actorId);
    const replay = await tx.supplierCatalogSync.findUnique({ where: { requestKey } });
    if (replay) { if (replay.actorId !== actorId || replay.sourceAccountId !== sourceAccountId) throw new SupplierCatalogError('conflict'); return { id: replay.id }; }
    const active = await tx.supplierCatalogSync.findFirst({ where: { status: { in: ['QUEUED', 'RUNNING'] } } });
    if (active) return { id: active.id };
    const last = await tx.supplierCatalogSync.findFirst({ orderBy: { createdAt: 'desc' } });
    if (last?.finishedAt && Date.now() - last.finishedAt.getTime() < 60_000) throw new SupplierCatalogError('conflict');
    const job = await tx.supplierCatalogSync.create({ data: { actorId, requestKey, sourceAccountId } });
    await tx.auditLog.create({ data: { actorId, action: 'supplier.catalog.requested', entityType: 'SupplierCatalogSync', entityId: job.id } });
    return { id: job.id };
  });
}
export async function runSupplierSync(db: PrismaClient, settings: TsimConfig, onlyId?: string, readPage?: (page: number, size: number) => Promise<unknown>) {
  if (settings.baseUrl !== TSIM_PRODUCTION_URL) throw new SupplierCatalogError('invalid');
  await db.supplierCatalogSync.updateMany({ where: { status: 'RUNNING', lockedUntil: { lt: new Date() }, attempts: { gte: 3 } }, data: { status: 'FAILED', finishedAt: new Date(), failureCode: 'WORKER_INTERRUPTED', leaseToken: null, lockedUntil: null } });
  const token = randomUUID();
  const jobs = await db.$queryRaw<SupplierCatalogSync[]>`
    WITH candidate AS (
      SELECT id FROM "SupplierCatalogSync" WHERE (${onlyId ?? null}::uuid IS NULL OR id=${onlyId ?? null}::uuid)
      AND (status='QUEUED' OR (status='RUNNING' AND "lockedUntil"<now() AND attempts<3))
      ORDER BY "createdAt" FOR UPDATE SKIP LOCKED LIMIT 1
    ) UPDATE "SupplierCatalogSync" s SET status='RUNNING',attempts=attempts+1,"leaseToken"=${token}::uuid,
      "lockedUntil"=now()+interval '3 minutes',"failureCode"=NULL,received=0,pages=0
    FROM candidate c WHERE s.id=c.id RETURNING s.*
  `;
  const job = jobs[0]; if (!job) return false;
  let lostLease = false;
  const heartbeat = setInterval(() => {
    void db.supplierCatalogSync.updateMany({ where: { id: job.id, leaseToken: token, status: 'RUNNING' }, data: { lockedUntil: new Date(Date.now() + 180_000) } }).then(result => { if (!result.count) lostLease = true; }).catch(() => { lostLease = true; });
  }, 30_000);
  try {
    if (settings.account !== job.sourceAccountId) throw new Error('SUPPLIER_ACCOUNT_CHANGED');
    await supplierOwner(db, job.actorId);
    const client = new TsimClient({ ...settings, allowPurchases: false });
    const fetchPage = readPage ?? ((page, size) => readSupplierPage(client, page, size));
    const firstRaw = await fetchPage(1, 100), first = parseTsimCatalogPage(firstRaw);
    if (!first.total || first.total > 50000 || first.last_page > 500) throw new Error('UNEXPECTED_CATALOGUE_SIZE');
    const rawPages: unknown[] = new Array(first.last_page); rawPages[0] = firstRaw;
    let next = 2, received = first.data.length, completed = 1;
    await db.supplierCatalogSync.updateMany({ where: { id: job.id, leaseToken: token }, data: { total: first.total, received, pages: completed } });
    await Promise.all(Array.from({ length: Math.min(2, Math.max(first.last_page - 1, 0)) }, async () => {
      while (next <= first.last_page) {
        if (lostLease) throw new Error('LEASE_LOST');
        const pageNumber = next++;
        const raw = await fetchPage(pageNumber, 100); const page = parseTsimCatalogPage(raw);
        if (page.current_page !== pageNumber || page.total !== first.total || page.per_page !== first.per_page || page.last_page !== first.last_page) throw new Error('INCOMPLETE_SUPPLIER_SNAPSHOT');
        rawPages[pageNumber - 1] = raw; received += page.data.length; completed++;
        await db.supplierCatalogSync.updateMany({ where: { id: job.id, leaseToken: token, status: 'RUNNING' }, data: { received: { increment: page.data.length }, pages: { increment: 1 } } });
      }
    }));
    validateTsimSnapshot(rawPages);
    if (lostLease) throw new Error('LEASE_LOST');
    await db.$transaction(async tx => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(814372904)`;
      await tx.$queryRaw`SELECT id FROM "SupplierCatalogSync" WHERE id=${job.id}::uuid FOR UPDATE`;
      const current = await tx.supplierCatalogSync.findUniqueOrThrow({ where: { id: job.id } });
      if (current.leaseToken !== token || current.status !== 'RUNNING') throw new Error('LEASE_LOST');
      await supplierOwner(tx, job.actorId);
      for (const raw of rawPages) await applyTsimCatalogPage(tx, raw, job.id);
      await tx.supplierCatalogSync.update({ where: { id: job.id }, data: { status: 'SUCCEEDED', finishedAt: new Date(), total: first.total, received, pages: completed, lockedUntil: null, leaseToken: null, failureCode: null } });
      await tx.auditLog.create({ data: { actorId: job.actorId, action: 'supplier.catalog.synced', entityType: 'SupplierCatalogSync', entityId: job.id } });
    }, { timeout: 240_000, maxWait: 30_000 });
  } catch (error) {
    lostLease = true;
    const failureCode = error instanceof TsimError ? `CATALOG_${error.kind.toUpperCase()}` : 'CATALOG_NOT_UPDATED';
    await db.supplierCatalogSync.updateMany({ where: { id: job.id, leaseToken: token, status: 'RUNNING' }, data: { status: 'FAILED', finishedAt: new Date(), failureCode, leaseToken: null, lockedUntil: null } });
  } finally { clearInterval(heartbeat); }
  return true;
}


// Production refresh reads only SKUs curated through the LETO workbook.
export const selectedSupplierWhere = { supplier: 'tsim', letoCode: { not: null } } as const;
export async function readSelectedSupplierPlan(client: TsimClient, sku: string) {
  for (let attempt=0;;attempt++) {
    try { return await client.planInfo(sku); }
    catch (error) {
      const temporary = error instanceof TsimError && (error.kind === 'invalid_response' || error.kind === 'transport' && (!error.httpStatus || error.httpStatus >= 500 || error.httpStatus === 429) || error.kind === 'rejected' && error.providerCode === 429);
      if (!temporary || attempt >= 2) throw error;
      await sleep(500 * 2**attempt);
    }
  }
}
export async function runSelectedSupplierSync(db: PrismaClient, settings: TsimConfig, onlyId?: string, readPlan?: (sku: string) => Promise<unknown>) {
  if (settings.baseUrl !== TSIM_PRODUCTION_URL) throw new SupplierCatalogError('invalid');
  await db.supplierCatalogSync.updateMany({ where: { status: 'RUNNING', lockedUntil: { lt: new Date() }, attempts: { gte: 3 } }, data: { status: 'FAILED', finishedAt: new Date(), failureCode: 'WORKER_INTERRUPTED', leaseToken: null, lockedUntil: null } });
  const token = randomUUID();
  const jobs = await db.$queryRaw<SupplierCatalogSync[]>`
    WITH candidate AS (
      SELECT id FROM "SupplierCatalogSync" WHERE (${onlyId ?? null}::uuid IS NULL OR id=${onlyId ?? null}::uuid)
      AND (status='QUEUED' OR (status='RUNNING' AND "lockedUntil"<now() AND attempts<3))
      ORDER BY "createdAt" FOR UPDATE SKIP LOCKED LIMIT 1
    ) UPDATE "SupplierCatalogSync" s SET status='RUNNING',attempts=attempts+1,"leaseToken"=${token}::uuid,
      "lockedUntil"=now()+interval '3 minutes',"failureCode"=NULL,received=0,pages=0
    FROM candidate c WHERE s.id=c.id RETURNING s.*
  `;
  const job = jobs[0]; if (!job) return false;
  let lostLease = false;
  const heartbeat = setInterval(() => {
    void db.supplierCatalogSync.updateMany({ where: { id: job.id, leaseToken: token, status: 'RUNNING' }, data: { lockedUntil: new Date(Date.now() + 180_000) } }).then(result => { if (!result.count) lostLease = true; }).catch(() => { lostLease = true; });
  }, 30_000);
  try {
    if (settings.account !== job.sourceAccountId) throw new Error('SUPPLIER_ACCOUNT_CHANGED');
    await supplierOwner(db, job.actorId);
    const client = new TsimClient({ ...settings, allowPurchases: false });
    const targets = await db.plan.findMany({ where: selectedSupplierWhere, select: { id: true, supplierPlanId: true }, orderBy: { id: 'asc' } });
    if (!targets.length || targets.length > 50000) throw new Error('NO_SELECTED_PLANS');
    const fetchPlan = readPlan ?? ((sku: string) => readSelectedSupplierPlan(client, sku));
    const results: unknown[] = new Array(targets.length);
    let next = 0, received = 0;
    await db.supplierCatalogSync.updateMany({ where: { id: job.id, leaseToken: token }, data: { total: targets.length } });
    await Promise.all(Array.from({ length: Math.min(2, targets.length) }, async () => {
      while (next < targets.length) {
        if (lostLease) throw new Error('LEASE_LOST');
        const index = next++, sku = targets[index].supplierPlanId;
        const raw = await fetchPlan(sku), parsed = tsimPlanSchema.parse(raw);
        if (parsed.channel_dataplan_id !== sku) throw new Error('SUPPLIER_IDENTITY_MISMATCH');
        results[index] = raw; received++;
        const progress = await db.supplierCatalogSync.updateMany({ where: { id: job.id, leaseToken: token, status: 'RUNNING' }, data: { received: { increment: 1 }, pages: { increment: 1 } } });
        if (!progress.count) throw new Error('LEASE_LOST');
      }
    }));
    const rawPages: unknown[] = [];
    for (let offset=0;offset<results.length;offset+=100) rawPages.push({ total: results.length, per_page: 100, current_page: offset/100+1, last_page: Math.ceil(results.length/100), data: results.slice(offset,offset+100) });
    validateTsimSnapshot(rawPages);
    if (lostLease) throw new Error('LEASE_LOST');
    await db.$transaction(async tx => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(814372904)`;
      await tx.$queryRaw`SELECT id FROM "SupplierCatalogSync" WHERE id=${job.id}::uuid FOR UPDATE`;
      const current = await tx.supplierCatalogSync.findUniqueOrThrow({ where: { id: job.id } });
      if (current.leaseToken !== token || current.status !== 'RUNNING') throw new Error('LEASE_LOST');
      await supplierOwner(tx, job.actorId);
      const currentTargets = await tx.plan.findMany({ where: selectedSupplierWhere, select: { id: true, supplierPlanId: true }, orderBy: { id: 'asc' } });
      if (JSON.stringify(currentTargets) !== JSON.stringify(targets)) throw new Error('SELECTED_CATALOG_CHANGED');
      for (const raw of rawPages) await applyTsimCatalogPage(tx, raw, job.id);
      await tx.supplierCatalogSync.update({ where: { id: job.id }, data: { status: 'SUCCEEDED', finishedAt: new Date(), total: targets.length, received, pages: received, lockedUntil: null, leaseToken: null, failureCode: null } });
      await tx.auditLog.create({ data: { actorId: job.actorId, action: 'supplier.catalog.synced', entityType: 'SupplierCatalogSync', entityId: job.id } });
    }, { timeout: 240_000, maxWait: 30_000 });
  } catch (error) {
    lostLease = true;
    const failureCode = error instanceof TsimError ? `CATALOG_${error.kind.toUpperCase()}` : 'CATALOG_NOT_UPDATED';
    await db.supplierCatalogSync.updateMany({ where: { id: job.id, leaseToken: token, status: 'RUNNING' }, data: { status: 'FAILED', finishedAt: new Date(), failureCode, leaseToken: null, lockedUntil: null } });
  } finally { clearInterval(heartbeat); }
  return true;
}
