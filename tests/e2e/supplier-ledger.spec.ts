import { test, expect } from '@playwright/test';
import { randomBytes, randomUUID } from 'node:crypto';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '../../src/generated/prisma/client';
import { hashToken } from '../../src/lib/auth/crypto';
import ExcelJS from 'exceljs';
const db = new PrismaClient({ adapter: new PrismaPg({ connectionString: process.env.E2E_DATABASE_URL! }) });
test.afterAll(async () => { await db.$disconnect(); });
test('owner records weighted supplier costs, a partial compensation and manual balance check; other roles cannot read or export', async ({ page, context, browser }) => {
  test.setTimeout(180000);
  const owner = await db.user.create({ data: { email: `${randomUUID()}@example.test`, role: 'ADMIN' } }), token = randomBytes(32).toString('hex');
  await db.session.create({ data: { userId: owner.id, tokenHash: hashToken(token), expiresAt: new Date(Date.now() + 600000) } }); await context.addCookies([{ name: 'esim_session', value: token, domain: 'localhost', path: '/', httpOnly: true, sameSite: 'Lax' }]);
  for (const role of ['SUPPORT','BUYER'] as const) {
    const user = await db.user.create({ data: { email: `${randomUUID()}@example.test`, role } }), st = randomBytes(32).toString('hex'); await db.session.create({ data: { userId: user.id, tokenHash: hashToken(st), expiresAt: new Date(Date.now() + 600000) } }); const other = await browser.newContext();
    try { await other.addCookies([{ name: 'esim_session', value: st, domain: 'localhost', path: '/', httpOnly: true, sameSite: 'Lax' }]); expect((await other.request.get('http://localhost:3100/api/admin/supplier-ledger')).status()).toBe(404); expect((await other.request.get('http://localhost:3100/api/admin/supplier-ledger/export?account=' + randomUUID())).status()).toBe(404); expect((await other.request.post('http://localhost:3100/api/admin/supplier-ledger', { headers: { Origin: 'http://localhost:3100' }, data: {} })).status()).toBe(404); } finally { await other.close(); }
  }
  const external = randomUUID();
  await page.setViewportSize({ width: 390, height: 844 }); await page.goto('/admin/supplier-ledger'); await page.getByText('Добавить счёт и начальный остаток', { exact: true }).click();
  await page.getByLabel('Название счёта', { exact: true }).fill('Счёт для проверки USD'); await page.getByLabel('ID счёта поставщика (не Secret)', { exact: true }).fill(external); await expect(page.getByLabel('Стоимость начального остатка, ₽', { exact: true })).toHaveValue(''); await page.getByLabel('Начальный остаток в валюте', { exact: true }).fill('100'); await page.getByLabel('Стоимость начального остатка, ₽', { exact: true }).fill('9000');
  async function reference(id: string, day: string) { await page.getByLabel('Дата операции UTC').fill(`2020-01-${day}T00:00`); await page.getByLabel('ID движения / ссылка на документ').fill(id); await page.getByLabel('Комментарий / основание').fill('Локальная проверка ручного журнала'); }
  await reference('opening', '01'); await page.getByRole('button', { name: 'Создать счёт', exact: true }).click(); await expect(page.getByRole('status')).toContainText('Запись сохранена');
  const account = await db.supplierLedgerAccount.findFirstOrThrow({ where: { externalAccountId: external } });
  const plan = await db.plan.create({ data: { supplierPlanId: randomUUID(), name: 'Пакет для финансовой проверки', durationDays: 7 } }); const order = await db.order.create({ data: { userId: owner.id, totalMinor: 100000, items: { create: { planId: plan.id, supplierPlanId: plan.supplierPlanId, position: 0, planName: plan.name, unitPriceMinor: 100000, durationDays: 7, isDaily: false } } }, include: { items: true } }); const op = await db.supplierOperation.create({ data: { orderItemId: order.items[0].id, supplier: 'tsim', supplierAccountId: external, testMode: true, status: 'SUCCEEDED' } });
  async function post(kind: string, amount: string, id: string, day: string, cost?: string) { await page.getByLabel('Вид движения', { exact: true }).selectOption(kind); await page.getByLabel(kind === 'CHECK' ? 'Баланс из кабинета поставщика' : 'Сумма в валюте счёта', { exact: true }).fill(amount); if (cost) await page.getByLabel('Стоимость в рублях с комиссиями, ₽', { exact: true }).fill(cost); await reference(id, day); await page.getByRole('button', { name: 'Записать движение', exact: true }).click(); await expect(page.getByRole('status')).toContainText('Запись сохранена'); }
  await post('TOPUP', '100', 'funding-1', '02', '11000');
  await page.getByLabel('Вид движения', { exact: true }).selectOption('PURCHASE'); await page.getByLabel('ID операции закупки LETO, если известен').fill(op.id); await page.getByLabel('Код пакета в журнале поставщика, если известен').fill(plan.supplierPlanId); await post('PURCHASE', '10', 'purchase-1', '03');
  const purchase = await db.supplierLedgerEntry.findFirstOrThrow({ where: { accountId: account.id, kind: 'PURCHASE' } }); expect(purchase.rubCostMinor).toBe(100000n);
  await post('TOPUP', '100', 'funding-2', '04', '14000'); await page.getByLabel('Вид движения', { exact: true }).selectOption('COMPENSATION'); await page.getByLabel('ID исходной записи закупки').fill(purchase.id); await post('COMPENSATION', '7', 'compensation-1', '05');
  expect((await db.supplierLedgerEntry.findFirstOrThrow({ where: { accountId: account.id, kind: 'COMPENSATION' } })).rubCostMinor).toBe(70000n);
  await post('CHECK', '296', '=1+1', '06'); await expect(page.getByRole('region', { name: 'Расчётный баланс' })).toContainText('расхождение 1 USD');
  const response = await page.request.get(`/api/admin/supplier-ledger?account=${account.id}`), body = await response.text(); expect(response.headers()['cache-control']).toContain('no-store'); expect(body).not.toContain('fingerprint'); expect(body).not.toContain('requestKey'); expect(JSON.parse(body).source).toBe('MANUAL');
  expect((await page.request.post('/api/admin/supplier-ledger', { headers: { Origin: 'https://foreign.example' }, data: {} })).status()).toBe(403);
  const downloadWait = page.waitForEvent('download'); await page.getByRole('link', { name: 'Скачать журнал Excel' }).click(); const download = await downloadWait, book = new ExcelJS.Workbook(); await book.xlsx.readFile((await download.path())!);
  const sheet = book.getWorksheet('Движения')!; expect(sheet.rowCount).toBe(7); expect(sheet.getCell('E4').value).toBe('100000'); expect(sheet.getCell('E6').value).toBe('70000'); expect(sheet.getCell('M7').value).toBe('=1+1'); expect(sheet.getCell('M7').type).toBe(ExcelJS.ValueType.String);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});
