import {startSupportThread,staffSupportAction} from '../src/lib/support/service';
import { createRefundClaim, changeRefundClaim } from '../src/lib/refund-claims/service';
import { postSupplierLedger } from '../src/lib/supplier-ledger/service';
import { changeContent } from '../src/lib/content/service';
import { defaultContent } from '../src/lib/content/defaults';
import { randomUUID } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { config } from 'dotenv';
import { Client } from 'pg';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '../src/generated/prisma/client';
import assert from 'node:assert/strict';

config({ path: ['.env.local', '.env'], quiet: true });

async function main() {
  // This check belongs to the local Compose environment and touches only its own disposable DBs.
  const port = process.env.POSTGRES_PORT ?? '5432';
  const admin = new Client({ connectionString: `postgresql://esim:esim_local_only@localhost:${port}/postgres` });
  const suffix = randomUUID().replaceAll('-', '');
  const sourceName = `esim_backup_${suffix}`;
  const restoredName = `esim_restore_${suffix}`;
  const created: string[] = [];
  let db: PrismaClient | undefined;
  let restored: Client | undefined;
  try {
    await admin.connect();
    for (const name of [sourceName, restoredName]) {
      await admin.query(`CREATE DATABASE "${name}"`);
      created.push(name);
    }
    const sourceUrl = `postgresql://esim:esim_local_only@localhost:${port}/${sourceName}`;
    execFileSync(process.execPath, ['node_modules/prisma/build/index.js', 'migrate', 'deploy'], {
      env: { ...process.env, DATABASE_URL: sourceUrl }, stdio: 'pipe',
    });
    db = new PrismaClient({ adapter: new PrismaPg({ connectionString: sourceUrl }), log: [] });
    const user = await db.user.create({ data: { email: 'backup-check@example.test' } });
    const order = await db.order.create({ data: { userId: user.id, totalMinor: 59000 } });
    const plan = await db.plan.create({ data: { supplierPlanId: randomUUID(), name: 'Backup tariff', durationDays: 7 } });
    const item = await db.orderItem.create({ data: { orderId: order.id, planId: plan.id, position: 0, planName: plan.name, supplierPlanId: plan.supplierPlanId, unitPriceMinor: 59000, cashPaidMinor: 59000, bonusEarnedPoints: 29, durationDays: 7, isDaily: false } });
    const lot = await db.bonusLot.create({ data: { orderItemId: item.id, amount: 29, remaining: 29, availableAt: new Date('2027-01-01T00:00:00Z'), expiresAt: new Date('2028-01-01T00:00:00Z') } });
    await db.bonusEntry.create({ data: { lotId: lot.id, eventKey: `earn:${item.id}`, kind: 'EARN', points: 29 } });
    await db.outbox.create({ data: { dedupKey: `test:${order.id}`, topic: 'backup-test', aggregateId: order.id } });
    const payment = await db.payment.create({ data: { orderId: order.id, provider: 'mock', providerAccountId: 'local-simulator', providerPaymentId: 'opaque-backup-payment', idempotencyKey: randomUUID(), status: 'REFUNDED', amountMinor: 59000, refundedMinor: 59000, verifiedAt: new Date(), requestFormat: 'local-mock-v1' } });
    await db.refund.create({ data: { orderId: order.id, paymentId: payment.id, actorId: user.id, provider: 'mock', providerAccountId: 'local-simulator', providerRefundId: 'opaque-backup-refund', requestKey: randomUUID(), idempotencyKey: randomUUID(), fingerprint: 'a'.repeat(64), status: 'SUCCEEDED', amountMinor: 59000, currency: 'RUB', testMode: true, reason: 'Backup journal check', requestBody: {}, requestFormat: 'local-mock-refund-v1', verifiedAt: new Date(), items: { create: { orderItemId: item.id, status: 'REFUNDED', cashMinor: 59000, restorePoints: 0, cancelPoints: 29 } } } });
    const contentOwner = await db.user.create({ data: { email: 'backup-owner@example.test', role: 'ADMIN' } });
    const savedContent = await changeContent(db, contentOwner.id, { action: 'save', key: 'faq', requestKey: randomUUID(), expectedRevision: 0, payload: { ...defaultContent('faq'), intro: 'Published backup text' } });
    const publishedContent = await changeContent(db, contentOwner.id, { action: 'publish', key: 'faq', requestKey: randomUUID(), expectedRevision: savedContent.revision, versionId: savedContent.versionId });
    await changeContent(db, contentOwner.id, { action: 'save', key: 'faq', requestKey: randomUUID(), expectedRevision: publishedContent.revision, payload: { ...defaultContent('faq'), intro: 'Private backup draft' } });
    await changeContent(db, contentOwner.id, { action: 'save', key: 'about', requestKey: randomUUID(), expectedRevision: 0, payload: { ...defaultContent('about'), title: 'Private information page draft' } });
    const deviceDraft = await changeContent(db, contentOwner.id, { action: 'save', key: 'compatibility', requestKey: randomUUID(), expectedRevision: 0, payload: { ...defaultContent('compatibility'), title: 'Published devices backup' } });
    const devicePublished = await changeContent(db, contentOwner.id, { action: 'publish', key: 'compatibility', requestKey: randomUUID(), expectedRevision: deviceDraft.revision, versionId: deviceDraft.versionId });
    await changeContent(db, contentOwner.id, { action: 'save', key: 'compatibility', requestKey: randomUUID(), expectedRevision: devicePublished.revision, payload: { ...defaultContent('compatibility'), title: 'Private devices draft' } });
    const ledger = await postSupplierLedger(db, contentOwner.id, { action: 'create', requestKey: randomUUID(), label: 'Backup supplier ledger', supplier: 'tsim', externalAccountId: 'backup-supplier', currency: 'USD', testMode: true, amount: '100', rubCost: '9000', estimated: false, reference: 'opening', reason: 'Backup test', occurredAt: '2020-01-01T00:00:00Z' });
    const ledgerMovement = (kind: string, amount: string, expectedSequence: number, extra: Record<string, unknown> = {}) => postSupplierLedger(db!, contentOwner.id, { action: 'entry', accountId: ledger.accountId, expectedSequence, kind, amount, rubCost: null, estimated: false, reference: randomUUID(), reason: 'Backup test', occurredAt: '2020-01-02T00:00:00Z', requestKey: randomUUID(), operationId: null, originalPurchaseId: null, recordedPlanId: null, ...extra });
    const ledgerPurchase = await ledgerMovement('PURCHASE', '10', 1);
    await ledgerMovement('TOPUP', '100', 2, { rubCost: '11000' });
    await ledgerMovement('COMPENSATION', '7', 3, { originalPurchaseId: ledgerPurchase.entryId });
    const claimOrder = await db.order.create({ data: { userId: user.id, totalMinor: 10000, paidAt: new Date(), status: 'PAID', refundTimeZone: 'Europe/Moscow', items: { create: { planId: plan.id, supplierPlanId: plan.supplierPlanId, position: 0, planName: plan.name, unitPriceMinor: 10000, cashPaidMinor: 10000, durationDays: 7, isDaily: false } }, payments: { create: { provider: 'backup-claim', providerAccountId: 'local', providerPaymentId: randomUUID(), idempotencyKey: randomUUID(), status: 'SUCCEEDED', amountMinor: 10000, verifiedAt: new Date(), testMode: true } } }, include: { items: true } });
    const claim = await createRefundClaim(db, { kind: 'buyer', access: { userId: user.id } }, claimOrder.id, { orderItemId: claimOrder.items[0].id, category: 'TECHNICAL', reason: 'Backup claim private text', requestKey: randomUUID() });
    await changeRefundClaim(db, contentOwner.id, { id: claim.id, expectedRevision: 1, action: 'approve', message: 'Backup owner decision', requestKey: randomUUID() });
    const supportThread = await startSupportThread(db, {userId:user.id}, {category:'REFUND',text:'Backup support conversation',orderId:claimOrder.id,requestKey:randomUUID()});
    await staffSupportAction(db,contentOwner.id,supportThread.id,{action:'take',expectedRevision:1,requestKey:randomUUID()});
    await staffSupportAction(db,contentOwner.id,supportThread.id,{action:'reply',expectedRevision:2,text:'Backup support reply',requestKey:randomUUID()});
    await db.plan.update({ where: { id: plan.id }, data: { costAmount: '2', costCurrency: 'USD', costRevision: 2, costReviewedRevision: 2, supplierName: 'Supplier backup name', supplierSnapshot: { source: 'backup-test' } } });
    const supplierSync = await db.supplierCatalogSync.create({ data: { actorId: contentOwner.id, sourceAccountId: 'backup-supplier', requestKey: randomUUID(), status: 'SUCCEEDED', total: 1, received: 1, pages: 1, finishedAt: new Date() } });
    await db.supplierCostChange.create({ data: { planId: plan.id, syncId: supplierSync.id, revision: 2, previousAmount: '1', previousCurrency: 'USD', amount: '2', currency: 'USD' } });
    await db.supplierCostReview.create({ data: { planId: plan.id, actorId: contentOwner.id, revision: 2, requestKey: randomUUID() } });
    const dump = execFileSync('docker', ['compose', 'exec', '-T', 'db', 'pg_dump', '-U', 'esim', '-d', sourceName, '-Fc', '--no-owner', '--no-acl'], { maxBuffer: 16 * 1024 * 1024, stdio: ['pipe', 'pipe', 'pipe'] });
    execFileSync('docker', ['compose', 'exec', '-T', 'db', 'pg_restore', '-U', 'esim', '-d', restoredName, '--exit-on-error', '--no-owner', '--no-acl'], { input: dump, stdio: ['pipe', 'pipe', 'pipe'] });
    restored = new Client({ connectionString: `postgresql://esim:esim_local_only@localhost:${port}/${restoredName}` });
    await restored.connect();
    const rows = await restored.query('SELECT u.email, o."totalMinor", j.topic FROM "User" u JOIN "Order" o ON o."userId" = u.id JOIN "Outbox" j ON j."aggregateId" = o.id');
    assert.deepEqual(rows.rows, [{ email: 'backup-check@example.test', totalMinor: 59000, topic: 'backup-test' }]);
    const migrations = await restored.query('SELECT count(*)::int AS count FROM "_prisma_migrations" WHERE finished_at IS NOT NULL');
    assert.equal(migrations.rows[0].count, 16);
    const supplierCosts = await restored.query('SELECT p."costRevision", p."costReviewedRevision", c.amount::text, r.revision, s.status FROM "Plan" p JOIN "SupplierCostChange" c ON c."planId"=p.id JOIN "SupplierCostReview" r ON r."planId"=p.id JOIN "SupplierCatalogSync" s ON s.id=c."syncId"');
    assert.deepEqual(supplierCosts.rows, [{ costRevision: 2, costReviewedRevision: 2, amount: '2.000000', revision: 2, status: 'SUCCEEDED' }]);
    await assert.rejects(restored.query('UPDATE "SupplierCostChange" SET amount=3'));
    await assert.rejects(restored.query('DELETE FROM "SupplierCostReview"'));
    const bonus = await restored.query('SELECT l.amount, l.remaining, e.kind, e.points FROM "BonusLot" l JOIN "BonusEntry" e ON e."lotId" = l.id');
    assert.deepEqual(bonus.rows, [{ amount: 29, remaining: 29, kind: 'EARN', points: 29 }]);
    await assert.rejects(restored.query('UPDATE "BonusEntry" SET points = 30'));
    const refunds = await restored.query('SELECT p."refundedMinor", r.status::text AS status, i."cashMinor" FROM "Payment" p JOIN "Refund" r ON r."paymentId" = p.id JOIN "RefundItem" i ON i."refundId" = r.id');
    assert.deepEqual(refunds.rows, [{ refundedMinor: 59000, status: 'SUCCEEDED', cashMinor: 59000 }]);
    const content = await restored.query(`SELECT d.revision, p.payload->>'intro' AS published, v.payload->>'intro' AS draft FROM "ContentDocument" d JOIN "ContentVersion" p ON p.id = d."publishedVersionId" JOIN "ContentVersion" v ON v.id = d."draftVersionId" WHERE d.key = 'faq'`);
    assert.deepEqual(content.rows, [{ revision: 3, published: 'Published backup text', draft: 'Private backup draft' }]);
    await assert.rejects(restored.query('UPDATE "ContentVersion" SET number = 999'));
    await assert.rejects(restored.query('DELETE FROM "ContentAction"'));
    const infoContent = await restored.query(`SELECT p.payload->>'kind' AS kind, v.payload->>'title' AS draft FROM "ContentDocument" d JOIN "ContentVersion" p ON p.id = d."publishedVersionId" JOIN "ContentVersion" v ON v.id = d."draftVersionId" WHERE d.key = 'about'`);
    assert.deepEqual(infoContent.rows, [{ kind: 'article', draft: 'Private information page draft' }]);
    const devices = await restored.query(`SELECT p.payload->>'kind' AS kind, p.payload->>'title' AS published, v.payload->>'title' AS draft FROM "ContentDocument" d JOIN "ContentVersion" p ON p.id = d."publishedVersionId" JOIN "ContentVersion" v ON v.id = d."draftVersionId" WHERE d.key = 'compatibility'`);
    assert.deepEqual(devices.rows, [{ kind: 'devices', published: 'Published devices backup', draft: 'Private devices draft' }]);
    const supplierLedger = await restored.query('SELECT "balanceAtoms"::text AS atoms, "balanceRubMinor"::text AS rub FROM "SupplierLedgerEntry" ORDER BY sequence DESC LIMIT 1');
    assert.deepEqual(supplierLedger.rows, [{ atoms: '197000000', rub: '1973000' }]);
    await assert.rejects(restored.query(`UPDATE "SupplierLedgerEntry" SET reason = 'changed'`));
    await assert.rejects(restored.query('DELETE FROM "SupplierLedgerAccount"'));
    const claims = await restored.query('SELECT c.status, c.revision, count(e.id)::int AS events FROM "RefundClaim" c JOIN "RefundClaimEvent" e ON e."claimId" = c.id GROUP BY c.id');
    assert.deepEqual(claims.rows, [{ status: 'APPROVED', revision: 2, events: 2 }]);
    await assert.rejects(restored.query('DELETE FROM "RefundClaimEvent"'));
    const support = await restored.query('SELECT t.status, t.retention, count(m.id)::int AS messages FROM "SupportThread" t JOIN "SupportMessage" m ON m."threadId"=t.id GROUP BY t.id');
    assert.deepEqual(support.rows,[{status:'WAITING_CUSTOMER',retention:'REVIEW',messages:4}]);
    await assert.rejects(restored.query(`UPDATE "SupportMessage" SET body='changed'`));
    console.log('Backup restored successfully: schema, migrations, buyer, order, outbox immutable bonus journal and refund journal and CMS publications/drafts/history and supplier ledger and refund claims and support dialogue checked.');
  } finally {
    await db?.$disconnect();
    await restored?.end();
    for (const name of created.reverse()) await admin.query(`DROP DATABASE "${name}" WITH (FORCE)`);
    await admin.end();
  }
}

main().catch(() => {
  console.error('Local backup verification failed. Check that the project Compose database is running and POSTGRES_PORT matches.');
  process.exitCode = 1;
});
