import { test, expect } from '@playwright/test';
import { randomBytes, randomUUID } from 'node:crypto';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '../../src/generated/prisma/client';
import { hashToken } from '../../src/lib/auth/crypto';

const db = new PrismaClient({ adapter: new PrismaPg({ connectionString: process.env.E2E_DATABASE_URL! }) });
test.afterAll(async () => { await db.$disconnect(); });

test('owner follows the attention queue into a position and searches by email privately', async ({ page, context }) => {
  const owner = await db.user.create({ data: { email: `${randomUUID()}@example.test`, role: 'ADMIN' } });
  const token = randomBytes(32).toString('hex');
  await db.session.create({ data: { userId: owner.id, tokenHash: hashToken(token), expiresAt: new Date(Date.now() + 600000) } });
  await context.addCookies([{ name: 'esim_session', value: token, domain: 'localhost', path: '/', httpOnly: true, sameSite: 'Lax' }]);
  const plan = await db.plan.create({ data: { name: 'Тариф для проверки', supplierPlanId: randomUUID(), durationDays: 7 } });
  const buyerEmail = `${randomUUID()}@example.test`;
  const buyer = await db.user.create({ data: { email: buyerEmail } });
  const order = await db.order.create({ data: {
    userId: buyer.id, buyerEmail, buyerEmailVerifiedAt: new Date(), status: 'PAID', totalMinor: 99000, paidAt: new Date(Date.now() - 6 * 60000),
    items: { create: { planId: plan.id, supplierPlanId: plan.supplierPlanId, position: 0, planName: plan.name,
      unitPriceMinor: 99000, durationDays: 7, isDaily: false } },
    payments: { create: { provider: 'ozon', providerAccountId: 'e2e', providerPaymentId: randomUUID(),
      idempotencyKey: randomUUID(), amountMinor: 99000, status: 'SUCCEEDED', verifiedAt: new Date(), testMode: false } },
  } });
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/admin');
  await expect(page.getByRole('heading', { name: 'Требует внимания' })).toBeVisible();
  await expect(page.getByText('eSIM не готова через 5 минут после оплаты')).toBeVisible();
  await page.getByRole('link', { name: 'Открыть проверку выдачи' }).click();
  await expect(page.getByRole('heading', { name: `Заказ № ${order.id.slice(0, 8)}` })).toBeVisible();
  await expect(page.getByText('Закупка', { exact: true })).toBeVisible();
  await expect(page.getByText('Выдача eSIM', { exact: true })).toBeVisible();
  await page.getByText('Привязать уже выданный профиль', { exact: true }).click();
  await expect(page.getByLabel('Номер закупки TSim')).toBeVisible();
  await page.setViewportSize({ width: 390, height: 844 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.getByRole('link', { name: 'К заказам', exact: false }).click();
  await page.getByLabel('Номер заказа или email покупателя').fill(buyerEmail);
  await page.getByRole('button', { name: 'Найти заказ' }).click();
  await expect(page.getByRole('region', { name: 'Результаты поиска' }).getByText(`Заказ № ${order.id.slice(0, 8)}`)).toBeVisible();
  expect(page.url()).not.toContain(buyerEmail);
});
