import {test,expect} from '@playwright/test';
import {randomBytes,randomUUID} from 'node:crypto';
import {PrismaPg} from '@prisma/adapter-pg';
import {PrismaClient} from '../../src/generated/prisma/client';
import {hashToken} from '../../src/lib/auth/crypto';
const db=new PrismaClient({adapter:new PrismaPg({connectionString:process.env.E2E_DATABASE_URL!})});
const appURL=process.env.E2E_PRODUCTION_IMAGE?'https://localhost:3100':'http://localhost:3100';
test.afterAll(async()=>{await db.$disconnect();});
test('verified proof registers without a name and account navigation works in the compiled application',async({page})=>{
 test.setTimeout(120000);const proof=randomBytes(32).toString('hex'),email=`compiled-profile-${randomUUID()}@example.test`;
 await db.emailProof.create({data:{tokenHash:hashToken(proof),email,purpose:'LOGIN',binding:'login',expiresAt:new Date(Date.now()+600000)}});
 const response=await page.request.post('/api/auth/code/register',{headers:{Origin:appURL},data:{proof,name:'',marketing:false}});expect(response.status()).toBe(200);const user=await db.user.findUniqueOrThrow({where:{email}});expect(user.name).toBeNull();
 await page.goto('/account?tab=loyalty');await expect(page.getByRole('tab',{name:'Бонусы',exact:true})).toHaveAttribute('aria-selected','true');await page.getByRole('button',{name:'Условия бонусной программы'}).click();await expect(page.getByRole('dialog')).toContainText('9 960');await page.keyboard.press('Escape');
 await page.locator('header').getByRole('button',{name:'Меню профиля'}).click();await page.getByRole('menuitem',{name:'Данные профиля'}).click();await expect(page.getByRole('tab',{name:'Настройки',exact:true})).toHaveAttribute('aria-selected','true');
 await page.goto('/');await page.locator('footer').getByRole('link',{name:'Найти купленную eSIM'}).click();await expect(page).toHaveURL(/\/account$/);await expect(page.getByRole('tab',{name:'Мои eSIM',exact:true})).toHaveAttribute('aria-selected','true');
});
test('guest opens find-eSIM login dialog from desktop footer and mobile navigation',async({page})=>{
 await page.goto('/');await page.locator('footer').getByRole('link',{name:'Найти купленную eSIM'}).click();await expect(page.getByRole('dialog',{name:'Найти купленную eSIM',exact:true})).toBeVisible();await page.keyboard.press('Escape');await page.setViewportSize({width:390,height:844});await page.getByRole('button',{name:'Открыть меню',exact:true}).click();await page.getByRole('navigation',{name:'Мобильная навигация'}).getByRole('link',{name:'Найти купленную eSIM'}).click();await expect(page.getByRole('dialog',{name:'Найти купленную eSIM',exact:true})).toBeVisible();
});
