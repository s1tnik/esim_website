import { test, expect } from '@playwright/test';
import { randomBytes, randomUUID } from 'node:crypto';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '../../src/generated/prisma/client';
import { hashToken } from '../../src/lib/auth/crypto';
import ExcelJS from 'exceljs';
const db = new PrismaClient({ adapter: new PrismaPg({ connectionString: process.env.E2E_DATABASE_URL! }) });
test.afterAll(async () => { await db.$disconnect(); });
test('owner sees separate test cash flows and downloads a full private Excel; support and buyer cannot read finances', async ({ page, context, browser }) => {
  test.setTimeout(150000);
  const owner = await db.user.create({ data: { email: `${randomUUID()}@example.test`, role: 'ADMIN' } }), token = randomBytes(32).toString('hex');
  await db.session.create({ data: { userId: owner.id, tokenHash: hashToken(token), expiresAt: new Date(Date.now() + 600000) } });
  await context.addCookies([{ name: 'esim_session', value: token, domain: 'localhost', path: '/', httpOnly: true, sameSite: 'Lax' }]);
  const date = new Date('2051-01-02T00:00:00Z'), order = await db.order.create({ data: { userId: owner.id, totalMinor: 133337, status: 'DELIVERED', paidAt: date, buyerEmail: 'not-for-export@example.test' } });
  const payment = await db.payment.create({ data: { orderId: order.id, provider: 'finance-mock', providerAccountId: 'private-merchant', providerPaymentId: randomUUID(), idempotencyKey: randomUUID(), amountMinor: 133337, refundedMinor: 33337, testMode: true, status: 'SUCCEEDED', verifiedAt: date } });
  await db.refund.create({ data: { actorId: owner.id, orderId: order.id, paymentId: payment.id, provider: payment.provider, providerAccountId: payment.providerAccountId, providerRefundId: randomUUID(), requestKey: randomUUID(), fingerprint: 'a'.repeat(64), idempotencyKey: randomUUID(), amountMinor: 33337, currency: 'RUB', testMode: true, status: 'SUCCEEDED', verifiedAt: new Date('2051-01-03T00:00:00Z'), reason: 'Private reason', requestBody: {}, requestFormat: 'test-only' } });
  for (const role of ['SUPPORT', 'BUYER'] as const) {
    const user = await db.user.create({ data: { email: `${randomUUID()}@example.test`, role } }), st = randomBytes(32).toString('hex');
    await db.session.create({ data: { userId: user.id, tokenHash: hashToken(st), expiresAt: new Date(Date.now() + 600000) } });
    const other = await browser.newContext();
    try { await other.addCookies([{ name: 'esim_session', value: st, domain: 'localhost', path: '/', httpOnly: true, sameSite: 'Lax' }]); expect((await other.request.get('http://localhost:3100/api/admin/finance')).status()).toBe(404); expect((await other.request.get('http://localhost:3100/api/admin/finance/export')).status()).toBe(404); } finally { await other.close(); }
  }
  await page.setViewportSize({ width: 390, height: 844 }); await page.goto('/admin/finance');
  await page.getByLabel('С даты', { exact: true }).fill('2051-01-01'); await page.getByLabel('По дату включительно').fill('2051-01-03');
  await page.getByRole('button', { name: 'Построить отчёт', exact: true }).click(); await expect(page.getByText('Подтверждённых денежных операций за период нет.', { exact: true })).toBeVisible();
  await page.getByLabel('Операции', { exact: true }).selectOption('test'); await page.getByRole('button', { name: 'Построить отчёт', exact: true }).click();
  const result = page.getByRole('region', { name: 'Результаты финансового отчёта' });
  await expect(result.getByText(/Разница движения: 1\s000,00 RUB/)).toBeVisible(); await expect(result.getByText(/Подтверждённые возвраты: 333,37 RUB/)).toBeVisible();
  const downloadWait = page.waitForEvent('download'); await result.getByRole('link', { name: 'Скачать Excel' }).click(); const download = await downloadWait;
  expect(download.suggestedFilename()).toBe('leto-finance-test-2051-01-01-2051-01-03.xlsx');
  const file = await download.path(); expect(file).toBeTruthy(); const book = new ExcelJS.Workbook(); await book.xlsx.readFile(file!);
  expect(book.getWorksheet('Деньги')!.getCell('F2').value).toBe('133337'); expect(book.getWorksheet('Деньги')!.getCell('G2').value).toBe('33337'); expect(book.getWorksheet('Операции')!.rowCount).toBe(3);
  const response = await page.request.get('/api/admin/finance?from=2051-01-01&to=2051-01-03&mode=test'); expect(response.headers()['cache-control']).toContain('no-store'); const body = await response.text(); expect(body).not.toContain('not-for-export'); expect(body).not.toContain('private-merchant');
  expect((await page.request.get('/api/admin/finance?mode=test&mode=live')).status()).toBe(400);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});
