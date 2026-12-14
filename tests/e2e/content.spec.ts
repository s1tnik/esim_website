import { test, expect } from '@playwright/test';
import { randomBytes, randomUUID } from 'node:crypto';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '../../src/generated/prisma/client';
import { hashToken } from '../../src/lib/auth/crypto';
const db = new PrismaClient({ adapter: new PrismaPg({ connectionString: process.env.E2E_DATABASE_URL! }) });
test.afterAll(async () => { await db.$disconnect(); });
async function replaceText(editor: import('@playwright/test').Locator, text: string) {
  await editor.click();
  await editor.press('ControlOrMeta+a');
  await editor.page().keyboard.insertText(text);
  await expect(editor).toHaveText(text);
}
test('owner previews a private draft, publishes shared FAQ/compatibility, rolls back and edits installation; other roles cannot write', async ({ page, context, browser }) => {
  test.setTimeout(180000);
  const owner = await db.user.create({ data: { email: `${randomUUID()}@example.test`, role: 'ADMIN' } }), token = randomBytes(32).toString('hex');
  await db.session.create({ data: { userId: owner.id, tokenHash: hashToken(token), expiresAt: new Date(Date.now() + 600000) } });
  await context.addCookies([{ name: 'esim_session', value: token, domain: 'localhost', path: '/', httpOnly: true, sameSite: 'Lax' }]);
  for (const role of ['SUPPORT', 'BUYER'] as const) {
    const user = await db.user.create({ data: { email: `${randomUUID()}@example.test`, role } }), st = randomBytes(32).toString('hex');
    await db.session.create({ data: { userId: user.id, tokenHash: hashToken(st), expiresAt: new Date(Date.now() + 600000) } });
    const other = await browser.newContext();
    try { await other.addCookies([{ name: 'esim_session', value: st, domain: 'localhost', path: '/', httpOnly: true, sameSite: 'Lax' }]); expect((await other.request.get('http://localhost:3100/api/admin/content?key=faq')).status()).toBe(404); expect((await other.request.post('http://localhost:3100/api/admin/content', { headers: { Origin: 'http://localhost:3100' }, data: {} })).status()).toBe(404); } finally { await other.close(); }
  }
  const guest = await browser.newContext({ viewport: { width: 390, height: 844 } });
  try {
    const publicPage = await guest.newPage(), marker = `cms-draft-${randomUUID()}`, compatibility = `Совместимость ${randomUUID()}`, answer = `${marker} <script>window.__cmsInjected=1</script>`;
    await page.setViewportSize({ width: 390, height: 844 }); await page.goto('/admin/content');
    await replaceText(page.getByRole('textbox', { name: 'Ответ 1', exact: true }), answer);
    await page.locator('summary').filter({ hasText: /^Вопрос 2:/ }).click();
    await replaceText(page.getByRole('textbox', { name: 'Ответ 2', exact: true }), compatibility);
    await page.getByRole('button', { name: 'Предпросмотр', exact: true }).click(); await expect(page.getByRole('region', { name: 'Предпросмотр текста' })).toContainText(marker); await page.getByRole('dialog', { name: 'Предпросмотр', exact: true }).getByRole('button', { name: 'Вернуться к редактированию', exact: true }).click();
    expect(await (await guest.request.get('http://localhost:3100/help/faq')).text()).not.toContain(marker);
    await page.getByRole('button', { name: 'Сохранить черновик', exact: true }).click(); await expect(page.getByRole('status')).toContainText('Черновик сохранён');
    expect(await (await guest.request.get('http://localhost:3100/help/faq')).text()).not.toContain(marker);
    expect((await guest.request.get('http://localhost:3100/api/admin/content?key=faq')).status()).toBe(404);
    expect((await page.request.post('/api/admin/content', { headers: { Origin: 'https://foreign.example' }, data: {} })).status()).toBe(403);
    await page.getByRole('button', { name: 'Опубликовать черновик', exact: true }).click(); await expect(page.getByRole('status')).toContainText('Редакция опубликована');
    await publicPage.goto('/help/faq#what-is-esim'); await expect(publicPage.getByText(answer, { exact: true })).toBeVisible(); expect(await publicPage.evaluate(() => '__cmsInjected' in window)).toBe(false);
    await publicPage.goto('/'); expect(await publicPage.content()).toContain(marker);
    await publicPage.getByRole('link', { name: 'Проверить совместимость', exact: true }).first().click();
    await expect(publicPage.locator('#compatibility').getByText(compatibility, { exact: true })).toBeVisible();
    await page.getByRole('button', { name: 'История', exact: true }).click(); await page.getByRole('button', { name: 'Восстановить публикацию 0', exact: true }).click(); await expect(page.getByRole('status')).toContainText('Предыдущая публикация восстановлена', {timeout:60000}); await page.getByRole('dialog', {name:'История редакций',exact:true}).getByRole('button',{name:'Вернуться к редактированию',exact:true}).click();
    expect(await (await guest.request.get('http://localhost:3100/help/faq')).text()).not.toContain(marker);
    await page.getByLabel('Страница для редактирования').selectOption('installation'); await page.getByLabel('Текст раздела 1', { exact: true }).fill(`Инструкция ${marker}`);
    await page.getByRole('button', { name: 'Сохранить черновик', exact: true }).click(); await expect(page.getByRole('status')).toContainText('Черновик сохранён');
    await page.getByRole('button', { name: 'Опубликовать черновик', exact: true }).click(); await expect(page.getByRole('status')).toContainText('Редакция опубликована');
    await publicPage.goto('/help/installation'); await publicPage.getByRole('button',{name:'iPhone',exact:true}).click(); await expect(publicPage.getByText(`Инструкция ${marker}`, { exact: true })).toBeVisible(); expect(await publicPage.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await page.getByRole('button', { name: 'История', exact: true }).click(); await page.getByRole('button', { name: 'Восстановить публикацию 0', exact: true }).click(); await expect(page.getByRole('status')).toContainText('Предыдущая публикация восстановлена', {timeout:60000}); await page.getByRole('dialog', {name:'История редакций',exact:true}).getByRole('button',{name:'Вернуться к редактированию',exact:true}).click();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  } finally { await guest.close(); }
});

test('owner can hide a FAQ block, publish the change and show it again', async ({ page, context, browser }) => {
  test.setTimeout(180000);
  const owner = await db.user.create({ data: { email: `${randomUUID()}@example.test`, role: 'ADMIN' } });
  const token = randomBytes(32).toString('hex');
  await db.session.create({ data: { userId: owner.id, tokenHash: hashToken(token), expiresAt: new Date(Date.now() + 600000) } });
  await context.addCookies([{ name: 'esim_session', value: token, domain: 'localhost', path: '/', httpOnly: true, sameSite: 'Lax' }]);

  const guest = await browser.newContext({ viewport: { width: 390, height: 844 } });
  try {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/admin/content');
    const question = page.locator('summary').filter({ hasText: /^Вопрос 2:/ });
    await question.click();
    const text = page.getByLabel('Ответ 2', { exact: true });
    const answer = await text.innerText();
    const intro = await page.getByLabel('Вступление', { exact: true }).innerText();
    const hidden = page.getByRole('checkbox', { name: 'Скрыть вопрос 2', exact: true });
    const hiddenIntro = page.getByRole('checkbox', { name: 'Скрыть вступление', exact: true });
    await hidden.check();
    await hiddenIntro.check();
    await expect(text).toHaveText(answer, { useInnerText: true });
    await page.getByRole('button', { name: 'Предпросмотр', exact: true }).click();
    const preview = page.getByRole('region', { name: 'Предпросмотр текста' });
    await expect(preview).toBeVisible();
    await expect(preview).not.toContainText(answer.split('\n')[0]);
    await expect(preview).not.toContainText(intro);
    const dialog = page.getByRole('dialog', { name: 'Предпросмотр', exact: true });
    await dialog.getByRole('button', { name: 'Вернуться к редактированию', exact: true }).click();
    await page.getByRole('button', { name: 'Сохранить черновик', exact: true }).click();
    await expect(page.getByRole('status')).toContainText('Черновик сохранён');

    const publicPage = await guest.newPage();
    await publicPage.goto('http://localhost:3100/help/faq');
    await expect(publicPage.locator('.page-intro')).toHaveText(intro);
    await expect(publicPage.getByRole('link', { name: 'Проверить совместимость eSIM с моим телефоном' })).toHaveAttribute('href', '/help/faq#compatibility');

    await page.reload();
    await question.click();
    await expect(hidden).toBeChecked();
    await expect(hiddenIntro).toBeChecked();
    await expect(text).toHaveText(answer, { useInnerText: true });
    await page.getByRole('button', { name: 'Опубликовать черновик', exact: true }).click();
    await expect(page.getByRole('status')).toContainText('Редакция опубликована');
    await publicPage.reload();
    await expect(publicPage.locator('.page-intro')).toHaveCount(0);
    await expect(publicPage.getByRole('link', { name: 'Проверить совместимость eSIM с моим телефоном' })).toHaveAttribute('href', '/help/compatibility');
    expect(await publicPage.content()).not.toContain(answer);
    const support = await guest.request.get('http://localhost:3100/api/v1/support');
    expect(support.ok()).toBe(true);
    expect((await support.json()).categories.flatMap((category: {items: {id: string}[]}) => category.items).map((item: {id: string}) => item.id)).not.toContain('compatibility');

    await expect(hidden).toBeChecked();
    await hidden.uncheck();
    await hiddenIntro.uncheck();
    await page.getByRole('button', { name: 'Сохранить черновик', exact: true }).click();
    await expect(page.getByRole('status')).toContainText('Черновик сохранён');
    await page.getByRole('button', { name: 'Опубликовать черновик', exact: true }).click();
    await expect(page.getByRole('status')).toContainText('Редакция опубликована');
    await publicPage.goto('http://localhost:3100/help/faq#compatibility');
    await publicPage.reload();
    const restored = publicPage.locator('#compatibility .faq-answer');
    await expect(restored).toBeVisible();
    await expect(restored).toContainText(answer.split('\n').find(line => line.trim())!);
    await expect(publicPage.locator('.page-intro')).toHaveText(intro);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  } finally { await guest.close(); }
});
