import { test, expect } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import { readdir, readFile, unlink } from 'node:fs/promises';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '../../src/generated/prisma/client';
const db = new PrismaClient({ adapter: new PrismaPg({ connectionString: process.env.E2E_DATABASE_URL! }) });
test.afterAll(async () => { await db.$disconnect(); });
async function codeFor(email: string) {
  for (const name of await readdir('.local/mail')) {
    const mail = JSON.parse(await readFile(`.local/mail/${name}`, 'utf8'));
    if (mail.to === email && mail.code) { await unlink(`.local/mail/${name}`); return mail.code as string; }
  }
  throw new Error('Test code not found');
}
test('email code creates a named account only after proof and saves profile preferences', async ({ page }) => {
  const email = `code-${randomUUID()}@example.test`;
  await page.goto('/login');
  await page.getByLabel('Электронная почта', { exact: true }).fill(email);
  await page.getByRole('button', { name: 'Получить код', exact: true }).click();
  await expect(page.getByLabel('Код из письма', { exact: true })).toBeVisible();
  expect(await db.user.findUnique({ where: { email } })).toBeNull();
  await page.getByLabel('Код из письма', { exact: true }).fill(await codeFor(email));
  await page.getByRole('button', { name: 'Подтвердить код', exact: true }).click();
  await expect(page.getByLabel('Ваше имя')).toBeVisible();
  await expect(page.getByRole('checkbox')).not.toBeChecked();
  expect(await db.user.findUnique({ where: { email } })).toBeNull();
  await page.getByLabel('Ваше имя').fill('Анна');
  await page.getByRole('button', { name: 'Создать аккаунт', exact: true }).click();
  await expect(page).toHaveURL(/\/account$/);
  const user = await db.user.findUniqueOrThrow({ where: { email } });
  expect(user.name).toBe('Анна'); expect(user.marketingSubscribed).toBe(false);
  await page.getByRole('tab', { name: 'Настройки' }).click();
  await page.getByLabel('Имя', { exact: true }).fill('Анна Путешественница');
  await page.getByLabel('Получать новости и специальные предложения').check();
  await page.getByRole('button', { name: 'Сохранить профиль' }).click();
  await expect(page.getByRole('status')).toContainText('Данные профиля сохранены');
  expect((await db.user.findUniqueOrThrow({ where: { email } })).marketingSubscribed).toBe(true);
  await page.getByRole('button', { name: 'Выйти', exact: true }).click();
  await db.emailCodeChallenge.updateMany({ where: { email }, data: { createdAt: new Date(Date.now() - 61_000) } });
  await page.getByLabel('Электронная почта', { exact: true }).fill(email);
  await page.getByRole('button', { name: 'Получить код', exact: true }).click();
  await expect(page.getByLabel('Код из письма', { exact: true })).toBeVisible();
  await page.getByLabel('Код из письма', { exact: true }).fill(await codeFor(email));
  await page.getByRole('button', { name: 'Подтвердить код', exact: true }).click();
  await expect(page).toHaveURL(/\/account$/);
  expect(await db.user.count({ where: { email } })).toBe(1);
});
