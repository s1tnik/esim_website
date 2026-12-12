import { z } from 'zod';
import type { PrismaClient, Prisma } from '@/generated/prisma/client';
import { supplierOwner, SupplierCatalogError } from './sync';
export const supplierQuery = z.object({ q: z.string().trim().max(100).default(''), state: z.enum(['all','changed','unavailable']).default('all'), page: z.coerce.number().int().min(1).max(5000).default(1) }).strict();
const syncSelect = { id: true, status: true, total: true, received: true, pages: true, createdAt: true, finishedAt: true, failureCode: true } as const;
export const supplierPlanSelect = {
  id: true, letoCode: true, supplierPlanId: true, name: true, supplierName: true,
  supplierActive: true, costAmount: true, costCurrency: true, costRevision: true, costReviewedRevision: true,
  lastSyncedAt: true, supplierSnapshot: true,
  costChanges: { orderBy: { revision: 'desc' as const }, take: 1, select: { previousAmount: true, previousCurrency: true, revision: true, createdAt: true } },
} satisfies Prisma.PlanSelect;
export type SupplierPriceRow = Prisma.PlanGetPayload<{ select: typeof supplierPlanSelect }>;
function where(db: PrismaClient, input: z.infer<typeof supplierQuery>): Prisma.PlanWhereInput {
  return { supplier: 'tsim', letoCode: { not: null },
    ...(input.q ? { OR: ['name','supplierName','supplierPlanId','letoCode'].map(key => ({ [key]: { contains: input.q, mode: 'insensitive' } })) } : {}),
    ...(input.state === 'changed' ? { costRevision: { gt: db.plan.fields.costReviewedRevision } } : {}),
    ...(input.state === 'unavailable' ? { supplierActive: false, lastSyncedAt: { not: null } } : {}),
  };
}
export function supplierRow(row: SupplierPriceRow) {
  const previous = row.costChanges[0];
  return { id: row.id, letoCode: row.letoCode, supplierPlanId: row.supplierPlanId, name: row.name, supplierName: row.supplierName,
    available: row.lastSyncedAt ? row.supplierActive : null, cost: row.costAmount?.toString() ?? null, currency: row.costCurrency,
    revision: row.costRevision, changed: row.costRevision > row.costReviewedRevision,
    previousCost: previous?.previousAmount?.toString() ?? null, previousCurrency: previous?.previousCurrency ?? null,
    changedAt: previous?.createdAt.toISOString() ?? null, updatedAt: row.lastSyncedAt?.toISOString() ?? null,
  };
}
export async function supplierCatalogView(db: PrismaClient, actorId: string, raw: unknown) {
  const input = supplierQuery.parse(raw), filter = where(db, input);
  return db.$transaction(async tx => {
    await supplierOwner(tx, actorId);
    const [total, rows, latest, successful] = await Promise.all([
      tx.plan.count({ where: filter }), tx.plan.findMany({ where: filter, select: supplierPlanSelect, orderBy: { supplierPlanId: 'asc' }, take: 10, skip: (input.page-1)*10 }),
      tx.supplierCatalogSync.findFirst({ orderBy: { createdAt: 'desc' }, select: syncSelect }),
      tx.supplierCatalogSync.findFirst({ where: { status: 'SUCCEEDED' }, orderBy: { finishedAt: 'desc' }, select: syncSelect }),
    ]);
    return { total, page: input.page, pageSize: 10, rows: rows.map(supplierRow), latest, successful };
  }, { isolationLevel: 'RepeatableRead' });
}
export async function supplierExportRows(db: PrismaClient, actorId: string, raw: unknown) {
  const input = supplierQuery.parse(raw), filter = where(db, input);
  return db.$transaction(async tx => {
    await supplierOwner(tx, actorId);
    const successful = await tx.supplierCatalogSync.findFirst({ where: { status: 'SUCCEEDED' }, orderBy: { finishedAt: 'desc' }, select: syncSelect });
    if (!successful) throw new SupplierCatalogError('unavailable');
    const count = await tx.plan.count({ where: filter });
    if (count > 50000) throw new SupplierCatalogError('invalid');
    const rows = await tx.plan.findMany({ where: filter, select: supplierPlanSelect, orderBy: { supplierPlanId: 'asc' } });
    return { rows, successful };
  }, { isolationLevel: 'RepeatableRead', timeout: 60_000 });
}
export const supplierReviewInput = z.object({ planId: z.uuid(), revision: z.number().int().positive(), requestKey: z.uuid() }).strict();
export async function reviewSupplierPrice(db: PrismaClient, actorId: string, raw: unknown) {
  const input = supplierReviewInput.parse(raw);
  return db.$transaction(async tx => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(814372904)`;
    await supplierOwner(tx, actorId);
    const replay = await tx.supplierCostReview.findUnique({ where: { requestKey: input.requestKey } });
    if (replay) { if (replay.actorId !== actorId || replay.planId !== input.planId || replay.revision !== input.revision) throw new SupplierCatalogError('conflict'); return { reviewed: true }; }
    const plan = await tx.plan.findUnique({ where: { id: input.planId } });
    if (!plan || plan.supplier !== 'tsim') throw new SupplierCatalogError('invalid');
    if (plan.costRevision !== input.revision) throw new SupplierCatalogError('conflict');
    if (plan.costReviewedRevision === input.revision) return { reviewed: true };
    await tx.supplierCostReview.create({ data: { actorId, planId: plan.id, revision: input.revision, requestKey: input.requestKey } });
    await tx.plan.update({ where: { id: plan.id }, data: { costReviewedRevision: input.revision } });
    await tx.auditLog.create({ data: { actorId, action: 'supplier.cost.reviewed', entityType: 'Plan', entityId: plan.id } });
    return { reviewed: true };
  });
}
