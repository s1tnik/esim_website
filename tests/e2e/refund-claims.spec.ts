import { test, expect, type BrowserContext } from '@playwright/test';
import { randomBytes, randomUUID } from 'node:crypto';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '../../src/generated/prisma/client';
import { hashToken } from '../../src/lib/auth/crypto';
const db = new PrismaClient({ adapter: new PrismaPg({ connectionString: process.env.E2E_DATABASE_URL! }) });
test.afterAll(async () => { await db.$disconnect(); });
async function login(context: BrowserContext, role: 'ADMIN' | 'SUPPORT' | 'BUYER') {
  const user = await db.user.create({ data: { email: `${randomUUID()}@example.test`, role } }), token = randomBytes(32).toString('hex');
  await db.session.create({ data: { userId: user.id, tokenHash: hashToken(token), expiresAt: new Date(Date.now() + 600000) } }); await context.addCookies([{ name: 'esim_session', value: token, domain: 'localhost', path: '/', httpOnly: true, sameSite: 'Lax' }]); return user;
}
test('buyer submits a position claim on mobile, support forwards privately, owner decides without faking a bank return', async ({ page, context, browser }) => {
  test.setTimeout(180000); const user = await login(context, 'BUYER');
  const plan = await db.plan.create({ data: { name: 'Пакет заявки', supplierPlanId: randomUUID(), durationDays: 7 } });
  const order = await db.order.create({ data: { userId: user.id, status: 'PAID', paidAt: new Date(), refundTimeZone: 'Europe/Moscow', totalMinor: 59000, items: { create: { planId: plan.id, supplierPlanId: plan.supplierPlanId, position: 0, planName: plan.name, unitPriceMinor: 59000, cashPaidMinor: 59000, durationDays: 7, isDaily: false } }, payments: { create: { provider: 'claims-test', providerPaymentId: randomUUID(), providerAccountId: 'local', status: 'SUCCEEDED', amountMinor: 59000, verifiedAt: new Date(), testMode: true, idempotencyKey: randomUUID() } } }, include: { items: true } });
  await page.setViewportSize({ width: 390, height: 844 }); await page.goto(`/account/orders/${order.id}`);
  await page.getByLabel('Описание', { exact: true }).fill('Скрытые контакты: buyer-private@example.test +79991234567 LPA:private'); await page.getByRole('button', { name: 'Подать заявку', exact: true }).click(); await expect(page.getByRole('status')).toContainText('Заявка получена');
  expect(await db.refundClaim.count({ where: { orderId: order.id } })).toBe(1); expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  expect((await page.request.get('/api/admin/refund-claims')).status()).toBe(404);
  const supportContext = await browser.newContext(), ownerContext = await browser.newContext();
  try {
    await login(supportContext, 'SUPPORT'); const supportPage = await supportContext.newPage(); await supportPage.goto('/admin/refund-claims');
    const article = supportPage.getByRole('article').filter({ hasText: order.id }); await expect(article).toBeVisible(); await expect(article).not.toContainText('buyer-private'); await expect(article.getByRole('button', { name: 'Одобрить', exact: true })).toHaveCount(0);
    await article.getByRole('button', { name: 'Взять в работу', exact: true }).click(); await expect(supportPage.getByRole('status')).toContainText('Изменения сохранены');
    await article.getByLabel('Сообщение', { exact: true }).fill('private-support-note@example.test'); await article.getByRole('button', { name: 'Заметка владельцу', exact: true }).click(); await expect(article.getByText('Добавлена внутренняя заметка', { exact: false })).toBeVisible();
    const body = await (await supportPage.request.get('/api/admin/refund-claims')).text(); for (const secret of ['buyer-private','private-support-note','79991234567','LPA:private']) expect(body).not.toContain(secret);
    await login(ownerContext, 'ADMIN'); const ownerPage = await ownerContext.newPage(); await ownerPage.goto('/admin/refund-claims'); const ownerArticle = ownerPage.getByRole('article').filter({ hasText: order.id }); await expect(ownerArticle).toContainText('buyer-private'); await expect(ownerArticle).toContainText('private-support-note');
    await ownerArticle.getByLabel('Сообщение', { exact: true }).fill('Проверка завершена, заявка одобрена.'); await ownerArticle.getByRole('button', { name: 'Одобрить', exact: true }).click(); await expect(ownerArticle).toContainText('Одобрена · возврат ещё не подтверждён'); await expect(ownerArticle).toContainText('Денежный возврат не запущен');
    await page.getByRole('button', { name: 'Обновить заявки' }).click(); await expect(page.getByText('Одобрена · возврат ещё не подтверждён', { exact: true })).toBeVisible(); await expect(page.getByText('Решение: Проверка завершена, заявка одобрена.', { exact: true })).toBeVisible(); expect(await db.refund.count({ where: { orderId: order.id } })).toBe(0);
    expect((await supportPage.request.post('/api/admin/refund-claims', { headers: { Origin: 'https://foreign.example' }, data: {} })).status()).toBe(403);
  } finally { await supportContext.close(); await ownerContext.close(); }
});
