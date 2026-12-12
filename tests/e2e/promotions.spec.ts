import { test, expect } from '@playwright/test';
import { randomBytes, randomUUID } from 'node:crypto';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '../../src/generated/prisma/client';
import { hashToken } from '../../src/lib/auth/crypto';
const appURL=process.env.E2E_PRODUCTION_IMAGE?'https://localhost:3100':'http://localhost:3100';
const db = new PrismaClient({ adapter: new PrismaPg({ connectionString: process.env.E2E_DATABASE_URL! }) });
test.use({ trace: 'retain-on-failure' });
test.afterAll(async () => { await db.$disconnect(); });
test(process.env.E2E_PRODUCTION_IMAGE ? 'owner creates coupon but compiled application blocks the local payment adapter' : 'owner creates coupon, buyer previews exact discount and pays once; cashback stays pending', async ({ browser }) => {
  test.setTimeout(180_000);
  async function signed(role: 'ADMIN' | 'BUYER' | 'SUPPORT') {
    const user = await db.user.create({ data: { email: `${randomUUID()}@example.test`, name: 'Покупатель', role } });
    const token = randomBytes(32).toString('hex');
    await db.session.create({ data: { userId: user.id, tokenHash: hashToken(token), emailVerifiedAt: new Date(), expiresAt: new Date(Date.now() + 600000) } });
    const context = await browser.newContext({ ignoreHTTPSErrors:Boolean(process.env.E2E_PRODUCTION_IMAGE), viewport: { width: 390, height: 844 } });
    await context.addCookies([{ name: 'esim_session', value: token, domain: 'localhost', path: '/', httpOnly: true, sameSite: 'Lax' }]);
    const page = await context.newPage(); page.setDefaultNavigationTimeout(90_000); page.setDefaultTimeout(20_000); return { user, context, page };
  }
  const admin = await signed('ADMIN'), buyer = await signed('BUYER'), support = await signed('SUPPORT');
  try {
    const plan = await db.plan.create({ data: { supplier: 'demo', supplierPlanId: randomUUID(), name: 'Тариф с бонусами', durationDays: 7, dataAllowanceMb: 1024, supplierActive: true, published: true, prices: { create: { amountMinor: 100000, active: true } } } });
    const source = await db.order.create({ data: { userId: buyer.user.id, totalMinor: 10000, paidAt: new Date(Date.now() - 30 * 86400000), status: 'DELIVERED', items: { create: { planId: plan.id, position: 0, planName: 'Предыдущая покупка', supplierPlanId: 'private', unitPriceMinor: 10000, cashPaidMinor: 10000, durationDays: 7, isDaily: false } } }, include: { items: true } });
    await db.bonusLot.create({ data: { orderItemId: source.items[0].id, amount: 200, remaining: 200, availableAt: new Date(Date.now() - 86400000), expiresAt: new Date(Date.now() + 300 * 86400000) } });
    const code = `SAVE-${randomUUID()}`.toUpperCase();
    expect((await support.context.request.get(appURL + '/api/admin/coupons')).status()).toBe(404);
    expect((await support.context.request.post(appURL + '/api/admin/coupons', { headers: { Origin: appURL }, data: { action: 'toggle', id: randomUUID(), enabled: true } })).status()).toBe(404);
    await admin.page.goto('/admin/coupons');
    await admin.page.getByLabel('Код', { exact: true }).fill(code);
    await admin.page.getByLabel('Скидка, %', { exact: true }).fill('10');
    await admin.page.getByLabel('Начало действия').fill(new Date(Date.now() - 86400000).toISOString().slice(0, 16));
    await admin.page.getByLabel('Конец действия').fill(new Date(Date.now() + 86400000).toISOString().slice(0, 16));
    await admin.page.getByLabel('Включить сразу').check();
    await admin.page.getByRole('button', { name: 'Создать промокод', exact: true }).click();
    await expect(admin.page.getByRole('status').filter({ hasText: 'Промокод создан.' })).toBeVisible();
    await buyer.page.goto(`/checkout/${plan.id}`);
    await buyer.page.getByLabel('Промокод', { exact: true }).fill(code);
    await buyer.page.getByLabel('Списать бонусы', { exact: true }).fill('50');
    await buyer.page.getByRole('checkbox',{name:/Я проверил/}).check();
    if(process.env.E2E_PRODUCTION_IMAGE){
      await expect(buyer.page.getByRole('button',{name:'Рассчитать скидку',exact:true})).toBeDisabled();
      expect(await db.order.count({where:{userId:buyer.user.id}})).toBe(1);
      return;
    }
    await buyer.page.getByRole('button', { name: 'Рассчитать скидку', exact: true }).click();
    await expect(buyer.page.getByLabel('Расчёт заказа')).toContainText('850', { timeout: 30000 });
    expect(await db.order.count({ where: { userId: buyer.user.id } })).toBe(1);
    await buyer.page.getByRole('button', { name: 'Оформить тестовый заказ', exact: true }).click();
    await expect(buyer.page).toHaveURL(/\/orders\/[a-f0-9-]+$/,{timeout:60000});
    const orderId = new URL(buyer.page.url()).pathname.split('/').at(-1)!;
    const order = await db.order.findUniqueOrThrow({ where: { id: orderId }, include: { items: true } });
    expect(order.totalMinor).toBe(85000); expect(order.items[0].bonusSpentPoints).toBe(50); expect(order.items[0].bonusEarnedPoints).toBe(42);
    await buyer.page.getByRole('button', { name: 'Перейти к тестовой оплате', exact: true }).click();
    await expect(buyer.page).toHaveURL(/127\.0\.0\.1:3101\/checkout/, { timeout: 30000 });
    await buyer.page.getByRole('button', { name: 'Подтвердить тестовую оплату' }).click();
    await expect(buyer.page).toHaveURL(new RegExp(`/orders/${orderId}$`));
    await expect(buyer.page.getByText('Оплачен', { exact: true })).toBeVisible();
    expect((await db.couponUse.findUniqueOrThrow({ where: { orderId } })).status).toBe('CONSUMED');
    const balance = await buyer.context.request.get(appURL + '/api/v1/loyalty');
    expect(balance.headers()['cache-control']).toContain('no-store');
    const json = await balance.json(); expect(json.availablePoints).toBe(150); expect(json.pendingPoints).toBe(42);
    await buyer.page.goto('/account'); await buyer.page.getByRole('tab', { name: 'Бонусы', exact: true }).click();
    await expect(buyer.page.getByText('Ваш уровень: Турист', { exact: true })).toBeVisible();
    expect(await buyer.page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    const stranger = await browser.newContext({ignoreHTTPSErrors:Boolean(process.env.E2E_PRODUCTION_IMAGE)});
    expect((await stranger.request.get(appURL + '/api/v1/loyalty')).status()).toBe(401); await stranger.close();
  } finally { await Promise.allSettled([admin.context.close(), buyer.context.close(), support.context.close()]); }
});
