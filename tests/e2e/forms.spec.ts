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
  await expect(page.getByLabel('Предпросмотр текста')).toBeVisible(); await page.getByRole('dialog', { name: 'Предпросмотр', exact: true }).getByRole('button', { name: 'Вернуться к редактированию', exact: true }).click();
  await page.getByRole('button', {name:'Сохранить черновик', exact:true}).click();
  await expect(page.getByRole('status')).toContainText('Черновик сохранён');
  await expect(select).toBeEnabled();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  const titleField=page.getByLabel('Заголовок страницы',{exact:true});
  await page.setViewportSize({width:1280,height:900});
  await expect(titleField).toHaveCSS('font-size','16px');
  await expect(textarea).toHaveCSS('font-size','16px');
  await page.setViewportSize({width:390,height:844});
  await titleField.fill('Несохранённая правка');
  await page.getByRole('button',{name:'Отменить изменения',exact:true}).click();
  const confirm=page.getByRole('dialog',{name:'Отменить несохранённые изменения?',exact:true});
  await confirm.getByRole('button',{name:'Продолжить редактирование',exact:true}).click();
  await expect(titleField).toHaveValue('Несохранённая правка');
  await page.getByRole('button',{name:'Отменить изменения',exact:true}).click();
  await confirm.getByRole('button',{name:'Отменить изменения',exact:true}).click();
  await expect(confirm).toHaveCount(0);
  await expect(titleField).toHaveValue('Проверка редактора');
  await page.getByRole('button',{name:'История',exact:true}).click();
  const history=page.getByRole('dialog',{name:'История редакций',exact:true});
  await history.getByRole('button',{name:/Просмотреть редакцию/}).first().click();
  const previewDialog=page.getByRole('dialog',{name:'Предпросмотр',exact:true});
  await expect(previewDialog).toBeVisible();
  const bounds=await previewDialog.boundingBox();expect(bounds!.height).toBeLessThan(844);expect(bounds!.width).toBeLessThan(390);
  await previewDialog.getByRole('button',{name:'Назад к истории',exact:true}).click();
  await expect(history).toBeVisible();await page.keyboard.press('Escape');
  await expect(page.getByRole('button',{name:'История',exact:true})).toBeFocused();
  await page.screenshot({ path: '.local/forms-admin-mobile.png', fullPage: true });
});

test('shared destination search uses one focus ring on the whole control',async({page})=>{
 test.setTimeout(120000);
 await page.goto('/');
 const hero=page.getByRole('combobox',{name:'Введите страну или город'});
 await hero.focus();await expect(hero).toHaveCSS('outline-style','none');await expect(hero).toHaveCSS('box-shadow','none');
 expect(await hero.locator('..').evaluate(el=>getComputedStyle(el).boxShadow)).not.toBe('none');
 await page.getByRole('button',{name:'Поиск направлений',exact:true}).click();
 const compact=page.getByRole('dialog').getByRole('combobox',{name:'Введите страну или город'});await compact.focus();await expect(compact).toHaveCSS('outline-style','none');await expect(compact).toHaveCSS('box-shadow','none');expect(await compact.locator('..').evaluate(el=>getComputedStyle(el).boxShadow)).not.toBe('none');
});

test('administration sections have space and internal pages provide a return link',async({page,context})=>{
 test.setTimeout(180000);
 const owner=await db.user.create({data:{email:`${randomUUID()}@example.test`,role:'ADMIN'}}),token=randomBytes(32).toString('hex');await db.session.create({data:{userId:owner.id,tokenHash:hashToken(token),expiresAt:new Date(Date.now()+600000)}});await context.addCookies([{name:'esim_session',value:token,domain:'localhost',path:'/',httpOnly:true,sameSite:'Lax'}]);
 await page.setViewportSize({width:390,height:844});await page.goto('/admin');
 const links=page.getByRole('navigation',{name:'Разделы админки'}).getByRole('link');await expect(links).toHaveCount(10);const first=(await links.nth(0).boundingBox())!,second=(await links.nth(1).boundingBox())!;expect(second.y-first.y-first.height).toBeGreaterThanOrEqual(10);
 for(const path of ['/admin/catalog','/admin/content','/admin/support']){await page.goto(path);await expect(page.getByRole('link',{name:'Назад к разделам админки',exact:true})).toHaveAttribute('href','/admin');}
 await page.getByRole('link',{name:'Назад к разделам админки',exact:true}).click();await expect(page.getByRole('heading',{name:'Администрирование',exact:true})).toBeVisible();
});
