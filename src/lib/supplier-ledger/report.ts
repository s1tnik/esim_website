import type { PrismaClient, SupplierLedgerEntry } from '@/generated/prisma/client';
import { supplierLedgerOwner, SupplierLedgerError } from './service';
import { rate } from './math';
function row(entry: SupplierLedgerEntry) {
  return { id: entry.id, sequence: entry.sequence, kind: entry.kind, amountAtoms: String(entry.amountAtoms), rubCostMinor: entry.rubCostMinor === null ? null : String(entry.rubCostMinor), valuation: entry.valuation, balanceAtoms: String(entry.balanceAtoms), balanceRubMinor: entry.balanceRubMinor === null ? null : String(entry.balanceRubMinor), balanceQuality: entry.balanceQuality, observedBalanceAtoms: entry.observedBalanceAtoms === null ? null : String(entry.observedBalanceAtoms), operationId: entry.operationId, originalPurchaseId: entry.originalPurchaseId, channel: entry.channel, reference: entry.reference, reason: entry.reason, packageMatches: entry.packageMatches, occurredAt: entry.occurredAt.toISOString(), rateRubPerUnit: rate(entry.basisRubMinor, entry.basisAtoms ?? 0n) };
}
export async function supplierLedgerAccounts(db: PrismaClient, actorId: string) {
  await supplierLedgerOwner(db, actorId);
  const accounts = await db.supplierLedgerAccount.findMany({ take: 100, orderBy: { createdAt: 'desc' }, select: { id: true, label: true, supplier: true, currency: true, testMode: true, entries: { orderBy: { sequence: 'desc' }, take: 1 } } });
  return accounts.map(({ entries, ...account }) => ({ ...account, last: entries[0] ? row(entries[0]) : null }));
}
export async function supplierLedgerReport(db: PrismaClient, actorId: string, id: string, page = 1, output: 'page' | 'export' = 'page') {
  if (!Number.isInteger(page) || page < 1 || page > 10000) throw new SupplierLedgerError('invalid');
  return db.$transaction(async tx => {
    await tx.$executeRaw`SET TRANSACTION READ ONLY`; await tx.$executeRaw`SET LOCAL statement_timeout = '5000ms'`; await supplierLedgerOwner(tx, actorId);
    const account = await tx.supplierLedgerAccount.findUnique({ where: { id } }); if (!account) throw new SupplierLedgerError('not_found');
    const limit = output === 'export' ? 5000 : 50, records = await tx.supplierLedgerEntry.findMany({ where: { accountId: id }, orderBy: { sequence: 'desc' }, take: limit + 1, skip: output === 'export' ? 0 : (page - 1) * limit });
    if (output === 'export' && records.length > limit) throw new SupplierLedgerError('export_limit');
    const last = await tx.supplierLedgerEntry.findFirst({ where: { accountId: id }, orderBy: { sequence: 'desc' } });
    const check = await tx.supplierLedgerEntry.findFirst({ where: { accountId: id, kind: 'CHECK' }, orderBy: { sequence: 'desc' } });
    const duplicates = await tx.supplierLedgerEntry.groupBy({ by: ['operationId'], where: { accountId: id, kind: 'PURCHASE', operationId: { not: null } }, _count: { _all: true }, having: { operationId: { _count: { gt: 1 } } } });
    const unmatched = await tx.supplierLedgerEntry.count({ where: { accountId: id, kind: 'PURCHASE', operationId: null } });
    const unknownCosts = await tx.supplierLedgerEntry.count({ where: { accountId: id, kind: { in: ['PURCHASE','FEE','DEBIT'] }, rubCostMinor: null } });
    const wrongPackage = await tx.supplierLedgerEntry.count({ where: { accountId: id, packageMatches: false } });
    const missingMovements = await tx.supplierOperation.count({ where: { supplier: account.supplier, supplierAccountId: account.externalAccountId, testMode: account.testMode, status: { in: ['SUCCEEDED','IN_PROGRESS','UNKNOWN'] }, ledgerEntries: { none: { accountId: id, kind: 'PURCHASE' } } } });
    const unknownOperationMode = await tx.supplierOperation.count({ where: { supplier: account.supplier, supplierAccountId: account.externalAccountId, testMode: null } });
    const operations = await tx.supplierOperation.findMany({ where: { supplier: account.supplier, supplierAccountId: account.externalAccountId, testMode: account.testMode }, orderBy: { createdAt: 'desc' }, take: 50, select: { id: true, status: true, orderItem: { select: { id: true, planName: true, supplierPlanId: true, order: { select: { id: true, channel: true } } } } } });
    return { operations, account: { id: account.id, label: account.label, supplier: account.supplier, externalAccountId: account.externalAccountId, currency: account.currency, testMode: account.testMode }, last: last ? row(last) : null, check: check ? { sequence: check.sequence, at: check.occurredAt.toISOString(), observedAtoms: String(check.observedBalanceAtoms), differenceAtoms: String(check.balanceAtoms - check.observedBalanceAtoms!), current: check.sequence === last?.sequence } : null, diagnostics: { duplicateOperations: duplicates.map(value => ({ operationId: value.operationId!, charges: value._count._all })), unmatched, unknownCosts, wrongPackage, missingMovements, unknownOperationMode }, entries: records.slice(0, limit).map(row), page, hasNext: records.length > limit, source: 'MANUAL' as const };
  }, { isolationLevel: 'RepeatableRead', timeout: 15000 });
}
export type SupplierLedgerReport = Awaited<ReturnType<typeof supplierLedgerReport>>;
