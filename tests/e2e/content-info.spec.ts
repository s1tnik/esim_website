import { test, expect } from '@playwright/test';
import { randomBytes, randomUUID } from 'node:crypto';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '../../src/generated/prisma/client';
import { hashToken } from '../../src/lib/auth/crypto';
const db = new PrismaClient({ adapter: new PrismaPg({ connectionString: process.env.E2E_DATABASE_URL! }) });
test.afterAll(async () => { await db.$disconnect(); });
test('owner previews and publishes an information page with the right route/title, then restores its baseline', async ({ page, context, browser }) => {
  test.setTimeout(150000);
  const owner = await db.user.create({ data: { email: `${randomUUID()}@example.test`, role: 'ADMIN' } }), token = randomBytes(32).toString('hex');
  await db.session.create({ data: { userId: owner.id, tokenHash: hashToken(token), expiresAt: new Date(Date.now() + 600000) } });
  await context.addCookies([{ name: 'esim_session', value: token, domain: 'localhost', path: '/', httpOnly: true, sameSite: 'Lax' }]);
  const guest = await browser.newContext({ viewport: { width: 390, height: 844 } });
  try {
    const publicPage = await guest.newPage(), marker = `info-cms-${randomUUID()}`, title = 'О LETO: проверка публикации', text = `${marker} <script>window.__infoCmsInjected=1</script>`;
    await page.setViewportSize({ width: 390, height: 844 }); await page.goto('/admin/content');
    await page.getByLabel('Страница для редактирования').selectOption('about');
    await page.getByLabel('Текст страницы', { exact: true }).fill(text); await page.getByLabel('Заголовок страницы', { exact: true }).fill(title);
    await expect(page.getByRole('link', { name: 'Открыть опубликованную страницу' })).toHaveAttribute('href', '/info/about');
    await page.getByRole('button', { name: 'Предпросмотр', exact: true }).click(); await expect(page.getByRole('region', { name: 'Предпросмотр текста' })).toContainText(marker); await page.getByRole('dialog', { name: 'Предпросмотр', exact: true }).getByRole('button', { name: 'Вернуться к редактированию', exact: true }).click();
    await page.getByRole('button', { name: 'Сохранить черновик', exact: true }).click(); await expect(page.getByRole('status')).toContainText('Черновик сохранён');
    expect(await (await guest.request.get('http://localhost:3100/info/about')).text()).not.toContain(marker);
    expect((await guest.request.get('http://localhost:3100/api/admin/content?key=about')).status()).toBe(404);
    await page.getByRole('button', { name: 'Опубликовать черновик', exact: true }).click(); await expect(page.getByRole('status')).toContainText('Редакция опубликована');
    await publicPage.goto('/info/about'); await expect(publicPage.getByRole('heading', { name: title, exact: true })).toBeVisible(); await expect(publicPage).toHaveTitle(`${title} | LETO eSIM`); await expect(publicPage.getByText(text, { exact: true })).toBeVisible(); expect(await publicPage.evaluate(() => '__infoCmsInjected' in window)).toBe(false);
    expect(await publicPage.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    const state = await (await page.request.get('/api/admin/content?key=about')).json();
    expect((await page.request.get(`/api/admin/content?key=installation&version=${state.published.id}`)).status()).toBe(404);
    for (const slug of ['contacts', 'seller', 'offer', 'privacy', 'payment']) expect((await guest.request.get(`http://localhost:3100/info/${slug}`)).status()).toBe(200);
    expect((await guest.request.get('http://localhost:3100/info/unapproved-page')).status()).toBe(404);
    expect((await guest.request.get('http://localhost:3100/help/about')).status()).toBe(404);
    await page.getByRole('button', { name: 'История', exact: true }).click(); await page.getByRole('button', { name: 'Восстановить публикацию 0', exact: true }).click(); await expect(page.getByRole('status')).toContainText('Предыдущая публикация восстановлена'); await page.getByRole('dialog', {name:'История редакций',exact:true}).getByRole('button',{name:'Вернуться к редактированию',exact:true}).click();
    expect(await (await guest.request.get('http://localhost:3100/info/about')).text()).not.toContain(marker);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  } finally { await guest.close(); }
});
