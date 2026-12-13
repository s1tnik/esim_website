import { createHash } from 'node:crypto';
import type { Prisma, PrismaClient } from '@/generated/prisma/client';
import { ledgerCommand } from './input';
import { bounded, parseDecimal, credit, debit, compensation, type Quality, type Balance } from './math';
export class SupplierLedgerError extends Error { constructor(readonly kind: 'forbidden' | 'invalid' | 'conflict' | 'not_found' | 'export_limit') { super(kind); } }
async function owner(tx: Pick<Prisma.TransactionClient, 'user'>, actorId: string) { if ((await tx.user.findUnique({ where: { id: actorId }, select: { role: true } }))?.role !== 'ADMIN') throw new SupplierLedgerError('forbidden'); }
export async function postSupplierLedger(db: PrismaClient, actorId: string, raw: unknown) {
  const result = ledgerCommand.safeParse(raw); if (!result.success) throw new SupplierLedgerError('invalid'); const command = result.data;
  const data = command.action === 'topup' ? {
    ...command, occurredAt: new Date().toISOString(), reference: `topup:${command.requestKey}`,
    reason: 'Пополнение баланса TSim', estimated: false,
  } : command;
  let amount: bigint, rub: bigint | null;
  try { amount = parseDecimal(data.amount, 6); rub = data.rubCost === null ? null : parseDecimal(data.rubCost, 2); } catch { throw new SupplierLedgerError('invalid'); }
  if (new Date(data.occurredAt) > new Date() || data.estimated && rub === null) throw new SupplierLedgerError('invalid');
  const fingerprint = createHash('sha256').update(JSON.stringify([actorId, command])).digest('hex');
  return db.$transaction(async tx => {
    await owner(tx, actorId);
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`supplier-ledger:${data.requestKey}`}, 0))`;
    const replay = await tx.supplierLedgerEntry.findUnique({ where: { requestKey: data.requestKey } });
    if (replay) { if (replay.fingerprint !== fingerprint) throw new SupplierLedgerError('conflict'); return { accountId: replay.accountId, entryId: replay.id, sequence: replay.sequence }; }
    let account;
    if (data.action === 'create') {
      const identity = JSON.stringify([data.supplier, data.externalAccountId, data.currency, data.testMode]);
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`supplier-ledger-account:${identity}`}, 0))`;
      if (await tx.supplierLedgerAccount.findFirst({ where: { supplier: data.supplier, externalAccountId: data.externalAccountId, currency: data.currency, testMode: data.testMode } })) throw new SupplierLedgerError('conflict');
      if (amount === 0n && rub !== null && rub !== 0n) throw new SupplierLedgerError('invalid');
      account = await tx.supplierLedgerAccount.create({ data: { label: data.label, supplier: data.supplier, externalAccountId: data.externalAccountId, currency: data.currency, testMode: data.testMode } });
    } else {
      await tx.$queryRaw`SELECT id FROM "SupplierLedgerAccount" WHERE id = ${data.accountId}::uuid FOR UPDATE`;
      account = await tx.supplierLedgerAccount.findUnique({ where: { id: data.accountId } }); if (!account) throw new SupplierLedgerError('not_found');
    }
    const previous = await tx.supplierLedgerEntry.findFirst({ where: { accountId: account.id }, orderBy: { sequence: 'desc' } });
    if (data.action === 'topup' && (account.supplier !== 'tsim' || account.currency !== 'USD' || !previous)) {
      throw new SupplierLedgerError('invalid');
    }
    if (data.action === 'entry' && (!previous || previous.sequence !== data.expectedSequence || new Date(data.occurredAt) < previous.occurredAt)) throw new SupplierLedgerError('conflict');
    if (await tx.supplierLedgerEntry.count({ where: { accountId: account.id, reference: data.reference } })) throw new SupplierLedgerError('conflict');
    const balance: Balance = previous ? { atoms: previous.balanceAtoms, rubMinor: previous.balanceRubMinor, quality: previous.balanceQuality as Quality } : { atoms: 0n, rubMinor: 0n, quality: 'FACT' };
    const kind = data.action === 'create' ? 'OPENING' : data.action === 'topup' ? 'TOPUP' : data.kind;
    let next = balance, cost = rub, valuation: string = rub === null ? 'UNKNOWN' : data.estimated ? 'ESTIMATE' : 'FACT';
    let basisAtoms: bigint | null = null, basisRub: bigint | null = null, observed: bigint | null = null;
    let operationId: string | null = null, originalPurchaseId: string | null = null, expectedPlanId: string | null = null, recordedPlanId: string | null = null, packageMatches: boolean | null = null;
    let channel: Prisma.SupplierLedgerEntryUncheckedCreateInput['channel'] = null;
    if (data.action === 'entry') {
      if ((data.kind === 'COMPENSATION') !== (data.originalPurchaseId !== null)) throw new SupplierLedgerError('invalid');
      if (!['TOPUP','CREDIT'].includes(kind) && (rub !== null || data.estimated)) throw new SupplierLedgerError('invalid');
      if (data.operationId && !['PURCHASE','FEE'].includes(kind) || data.recordedPlanId && kind !== 'PURCHASE') throw new SupplierLedgerError('invalid');
      if (data.operationId) {
        const op = await tx.supplierOperation.findUnique({ where: { id: data.operationId }, include: { orderItem: { select: { supplierPlanId: true, order: { select: { channel: true } } } } } });
        if (!op || op.supplier !== account.supplier || op.supplierAccountId !== account.externalAccountId || op.testMode !== account.testMode) throw new SupplierLedgerError('conflict');
        operationId = op.id; expectedPlanId = op.orderItem.supplierPlanId; channel = op.orderItem.order.channel;
      }
      if (kind === 'PURCHASE') { recordedPlanId = data.recordedPlanId; packageMatches = expectedPlanId && recordedPlanId ? expectedPlanId === recordedPlanId : null; }
    }
    try {
      if (kind === 'OPENING' || kind === 'TOPUP' || kind === 'CREDIT') {
        if (kind !== 'OPENING' && amount === 0n) throw new Error();
        if (amount === 0n) { cost = 0n; valuation = 'FACT'; }
        next = credit(balance, amount, cost, valuation as Quality);
      } else if (['PURCHASE','FEE','DEBIT'].includes(kind)) {
        basisAtoms = balance.atoms; basisRub = balance.rubMinor;
        const out = debit(balance, amount); cost = out.cost; valuation = out.valuation; next = out.next;
      } else if (kind === 'COMPENSATION' && data.action === 'entry') {
        const purchase = await tx.supplierLedgerEntry.findFirst({ where: { id: data.originalPurchaseId!, accountId: account.id, kind: 'PURCHASE' } }); if (!purchase) throw new SupplierLedgerError('not_found');
        const sums = await tx.supplierLedgerEntry.aggregate({ where: { originalPurchaseId: purchase.id }, _sum: { amountAtoms: true, rubCostMinor: true } });
        cost = compensation(purchase.amountAtoms, purchase.rubCostMinor, sums._sum.amountAtoms ?? 0n, sums._sum.rubCostMinor ?? 0n, amount); valuation = purchase.valuation;
        originalPurchaseId = purchase.id; operationId = purchase.operationId; expectedPlanId = purchase.expectedPlanId; channel = purchase.channel;
        basisAtoms = purchase.amountAtoms; basisRub = purchase.rubCostMinor;
        next = credit(balance, amount, cost, valuation as Quality);
      } else if (kind === 'CHECK') { observed = amount; amount = 0n; cost = null; valuation = 'NONE'; }
      bounded(next.atoms); if (next.rubMinor !== null) bounded(next.rubMinor);
    } catch (error) { if (error instanceof SupplierLedgerError) throw error; throw new SupplierLedgerError('invalid'); }
    const sequence = (previous?.sequence ?? 0) + 1;
    const entry = await tx.supplierLedgerEntry.create({ data: { accountId: account.id, sequence, kind, amountAtoms: amount, rubCostMinor: cost, valuation, basisAtoms, basisRubMinor: basisRub, balanceAtoms: next.atoms, balanceRubMinor: next.rubMinor, balanceQuality: next.quality, observedBalanceAtoms: observed, operationId, originalPurchaseId, recordedPlanId, expectedPlanId, packageMatches, channel, reference: data.reference, reason: data.reason, occurredAt: data.action === 'topup' ? new Date() : new Date(data.occurredAt), actorId, requestKey: data.requestKey, fingerprint } });
    await tx.auditLog.create({ data: { actorId, action: `supplier_ledger.${kind.toLowerCase()}`, entityType: 'SupplierLedgerEntry', entityId: entry.id } });
    return { accountId: account.id, entryId: entry.id, sequence };
  });
}
export { owner as supplierLedgerOwner };
