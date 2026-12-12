import { test, expect } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '../../src/generated/prisma/client';
const db = new PrismaClient({ adapter: new PrismaPg({ connectionString: process.env.E2E_DATABASE_URL! }) });
test.afterAll(async () => { await db.$disconnect(); });

test('tariff selection keeps duration, amount and conditions consistent across modal and checkout', async ({ page }) => {
  await db.country.upsert({ where: { code: 'EG' }, create: { code: 'EG', nameRu: 'Египет', region: 'Африка' }, update: {} });
  const variants = [
    { gb: 1, days: 7, price: 55000 },
    { gb: 7, days: 7, price: 99000 },
    { gb: 20, days: 7, price: 150000 },
    { gb: null, days: 7, price: 170000 },
    { gb: 10, days: 30, price: 250000 },
  ];
  const ids = [];
  for (const variant of variants) {
    const plan = await db.plan.create({ data: {
      supplier: 'demo', supplierPlanId: randomUUID(), name: `Example ${variant.gb ?? 'unlimited'}`,
      durationDays: variant.days, dataAllowanceMb: variant.gb === null ? null : variant.gb * 1024,
      unlimited: variant.gb === null, activationWindowDays: 90, networkTypes: ['4G/LTE', '5G'],
      hotspotAllowed: false, highSpeedDailyMb: variant.gb === null ? 2048 : null,
      throttledSpeedValue: variant.gb === null ? 512 : null, throttledSpeedUnit: variant.gb === null ? 'Kbps' : null,
      costAmount: '1', costCurrency: 'USD', published: true, supplierActive: true,
      coverages: { create: { countryCode: 'EG', operators: ['Example operator'] } },
      prices: { create: { amountMinor: variant.price, active: true } },
    } });
    ids.push(plan.id);
  }
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/countries/eg');
  const choice = page.getByRole('region', { name: 'Выбор тарифа', exact: true });
  const summary = page.getByRole('complementary', { name: 'Итог выбора', exact: true });
  await expect(choice.getByRole('radio')).toHaveCount(4);
  await expect(choice.getByRole('radio').first()).toBeChecked();
  await choice.locator('label.tariff-option').filter({ hasText: '7 ГБ' }).click();
  await expect(summary.getByLabel('Предварительный расчёт')).toContainText('990');
  await summary.getByRole('button', { name: 'Проверить совместимость' }).click();
  await expect(page.getByRole('dialog')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(choice.getByRole('radio').nth(1)).toBeChecked();
  await choice.locator('label.tariff-option').filter({ hasText: 'Безлимитный интернет' }).click();
  await expect(choice.locator('.tariff-details')).toContainText('2 ГБ в день');
  await expect(choice.locator('.tariff-details')).toContainText('512 Кбит/с');
  await page.getByLabel('На сколько дней нужен интернет?').selectOption('30');
  await expect(choice.getByRole('radio')).toHaveCount(1);
  await expect(choice.getByRole('radio')).toBeChecked();
  await expect(summary.getByLabel('Предварительный расчёт')).toContainText('2 500');
  await choice.getByLabel('Email для заказа').fill('traveller+trip@example.test');
  expect(await choice.getByLabel('Email для заказа').evaluate((input:HTMLInputElement)=>Boolean(input.form))).toBe(true);
  await summary.getByLabel('Промокод',{exact:true}).fill('EXAMPLE');
  await summary.getByRole('button',{name:'Проверить совместимость'}).click();await page.keyboard.press('Escape');
  await expect(choice.getByLabel('Email для заказа')).toHaveValue('traveller+trip@example.test');
  await expect(summary.getByLabel('Промокод',{exact:true})).toHaveValue('EXAMPLE');
  await expect(page).toHaveURL(new RegExp(`/countries/eg\\?plan=${ids[4]}$`));
  await page.reload();
  await expect(page.getByLabel('На сколько дней нужен интернет?')).toHaveValue('30');
  for (const width of [360, 430, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  }
  await page.goto('/countries/aq');
  await expect(page.getByRole('status')).toContainText('Пока нет доступных тарифов');
  await expect(page.getByRole('link', { name: 'Перейти к оформлению' })).toHaveCount(0);
});
