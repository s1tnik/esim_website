import { test, expect } from '@playwright/test';
import { randomBytes, randomUUID } from 'node:crypto';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '../../src/generated/prisma/client';
import { hashToken } from '../../src/lib/auth/crypto';
const db = new PrismaClient({ adapter: new PrismaPg({ connectionString: process.env.E2E_DATABASE_URL! }) });
test.afterAll(async () => { await db.$disconnect(); });

test('email form shows a stable animated pending button and recovers after failure', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  let release!: () => void, calls = 0;
  const gate = new Promise<void>(resolve => { release = resolve; });
  await page.route('**/api/auth/code/request', async route => {
    calls++; await gate;
    await route.fulfill({ status: 503, json: { message: 'Пробный сбой отправки' } });
  });
  await page.goto('/login');
  const input = page.getByLabel('Электронная почта', { exact: true });
  const button = page.getByRole('button', { name: 'Получить код', exact: true });
  await input.fill('forms@example.test');
  const before = await button.boundingBox();
  await input.press('Enter');
  try {
    await expect(button).toHaveAttribute('aria-busy', 'true');
    await expect(button).toBeDisabled();
    await expect(button.locator('.button-spinner')).toHaveCSS('animation-name', 'button-spin');
    const after = await button.boundingBox();
    expect(after!.width).toBeCloseTo(before!.width, 0);
    expect(after!.height).toBeCloseTo(before!.height, 0);
    await button.evaluate((element: HTMLButtonElement) => element.click());
    expect(calls).toBe(1);
  } finally { release(); }
  await expect(page.getByRole('status')).toContainText('Пробный сбой отправки');
  await expect(button).toBeEnabled();
  await expect(button).not.toHaveAttribute('aria-busy', 'true');
  await input.focus();
  await expect(input).toHaveCSS('outline-style', 'none');
  expect(await input.evaluate(el => {
    const label = document.querySelector(`label[for="${el.id}"]`)!;
    return el.getBoundingClientRect().top - label.getBoundingClientRect().bottom;
  })).toBeGreaterThanOrEqual(8);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await expect(button).toHaveCSS('transition-duration', '0s');
});

test('shared profile actions animate only the initiating button and native admin fields are consistent', async ({ page, context }) => {
  test.setTimeout(120_000);
  const owner = await db.user.create({ data: { email: `${randomUUID()}@example.test`, name: 'Forms owner', role: 'ADMIN' } });
  const token = randomBytes(32).toString('hex');
  await db.session.create({ data: { userId: owner.id, tokenHash: hashToken(token), expiresAt: new Date(Date.now() + 600_000) } });
  await context.addCookies([{ name: 'esim_session', value: token, domain: 'localhost', path: '/', httpOnly: true, sameSite: 'Lax' }]);
  let release!: () => void;
  const gate = new Promise<void>(resolve => { release = resolve; });
  await page.route('**/api/v1/profile', async route => { await gate; await route.fulfill({ status: 503, json: { message: 'Пробный сбой профиля' } }); });
  await page.goto('/account');
  await page.getByRole('tab', { name: 'Настройки' }).click();
  const save = page.getByRole('button', { name: 'Сохранить профиль' });
  const change = page.getByRole('button', { name: 'Изменить почту профиля' });
  await save.click();
  try {
    await expect(save).toHaveAttribute('aria-busy', 'true');
    await expect(change).toBeDisabled();
    await expect(change).not.toHaveAttribute('aria-busy', 'true');
    await expect(page.locator('.button-spinner')).toHaveCount(1);
  } finally { release(); }
  await expect(save).toBeEnabled();
  await expect(change).toBeEnabled();
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/admin/content');
  const textarea = page.locator('textarea').first();
  await expect(textarea).toBeVisible();
  await expect(textarea).toHaveCSS('background-color', 'rgb(255, 255, 255)');
  await expect(textarea).toHaveCSS('border-top-style', 'solid');
  const category = page.getByLabel('Раздел чата').first();
  await expect(category.locator('..')).toHaveCSS('row-gap', '8px');
  await expect(textarea.locator('..')).toHaveCSS('row-gap', '8px');
  const select = page.getByLabel('Страница для редактирования');
  expect((await select.boundingBox())!.height).toBeGreaterThanOrEqual(44);
  await select.focus();
  await expect(select).toHaveCSS('outline-style', 'none');
  await page.getByLabel('Заголовок страницы', {exact:true}).fill('Проверка редактора');
  await expect(select).toBeDisabled();
  await page.getByRole('button', {name:'Предпросмотр', exact:true}).click();
  await expect(page.getByLabel('Предпросмотр текста')).toBeVisible();
  await page.getByRole('button', {name:'Сохранить черновик', exact:true}).click();
  await expect(page.getByRole('status')).toContainText('Черновик сохранён');
  await expect(select).toBeEnabled();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  await page.screenshot({ path: '.local/forms-admin-mobile.png', fullPage: true });
});
