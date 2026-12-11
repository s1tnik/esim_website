import {test,expect,type BrowserContext} from '@playwright/test';
import {randomBytes,randomUUID} from 'node:crypto';
import {PrismaPg} from '@prisma/adapter-pg';
import {PrismaClient} from '../../src/generated/prisma/client';
import {hashToken} from '../../src/lib/auth/crypto';
test.use({actionTimeout:15000,navigationTimeout:30000});
const db=new PrismaClient({adapter:new PrismaPg({connectionString:process.env.E2E_DATABASE_URL!})});
test.afterAll(async()=>{await db.$disconnect();});
async function login(context:BrowserContext,role:'ADMIN'|'SUPPORT'|'BUYER') {const user=await db.user.create({data:{email:`${randomUUID()}@example.test`,role}}),token=randomBytes(32).toString('hex');await db.session.create({data:{userId:user.id,tokenHash:hashToken(token),expiresAt:new Date(Date.now()+600000)}});await context.addCookies([{name:'esim_session',value:token,domain:'localhost',path:'/',httpOnly:true,sameSite:'Lax'}]);return user;}
test('guest chooses a section, gets the delayed published FAQ, then staff replies in the same private conversation',async({page,browser})=>{
 test.setTimeout(180000);await page.setViewportSize({width:390,height:844});await page.goto('/');
 await expect(page.getByRole('dialog')).toHaveCount(0);await page.getByRole('button',{name:'Открыть поддержку',exact:true}).click();const dialog=page.getByRole('dialog');await expect(dialog.getByRole('button',{name:'Об eSIM',exact:true})).toBeVisible();await expect(dialog.getByLabel('Ваш вопрос')).toHaveCount(0);await expect(dialog.getByRole('button',{name:'Позвать сотрудника',exact:true})).toHaveCount(0);
 await dialog.getByRole('button',{name:'Об eSIM',exact:true}).click();await expect(dialog.getByRole('button',{name:'Другой вопрос',exact:true})).toBeVisible();
 const created=page.waitForResponse(r=>r.url().endsWith('/api/v1/support/threads')&&r.request().method()==='POST');await dialog.getByRole('button',{name:'Как проверить, поддерживает ли мой телефон eSIM?',exact:true}).click();const result=await (await created).json();const threadId=result.id;expect(threadId).toBeTruthy();
 await expect(dialog.getByRole('status')).toContainText('Помощник готовит ответ');await expect(dialog.getByRole('log')).not.toContainText('Наберите *#06#');await expect(dialog.getByRole('log')).toContainText('Наберите *#06#',{timeout:15000});
 await dialog.getByRole('button',{name:'Задать вопрос',exact:true}).click();await dialog.getByLabel('Ваш вопрос', {exact:true}).fill('Почта ivan@example.ru, телефон +79991234567. Позовите сотрудника');await dialog.getByRole('button',{name:'Отправить',exact:true}).click();await expect(dialog.getByRole('log')).toContainText('График поддержки пока не задан');
 await dialog.getByRole('button',{name:'Закрыть',exact:true}).click();await page.reload();await page.getByRole('button',{name:'Открыть поддержку',exact:true}).click();await expect(page.getByRole('log')).toContainText('Позовите сотрудника');
 
 const other=await browser.newContext(),staff=await browser.newContext(),owner=await browser.newContext();
 try{
 expect((await other.request.get(`http://localhost:3100/api/v1/support/threads/${threadId}`)).status()).toBe(404);
 await login(staff,'SUPPORT');const staffPage=await staff.newPage();await staffPage.goto('/admin');await expect(staffPage).toHaveURL(/\/admin\/support$/);await staffPage.getByRole('navigation',{name:'Очередь поддержки'}).getByRole('button').filter({hasText:threadId}).click();const staffDialog=staffPage.getByRole('region',{name:'Диалог поддержки'});
 await expect(staffDialog).toContainText('Позовите сотрудника');await expect(staffDialog).not.toContainText('ivan@example.ru');await expect(staffDialog).not.toContainText('79991234567');
 const response=await staffPage.request.get(`/api/admin/support/${threadId}`),raw=await response.text();expect(raw).not.toContain('ivan@example.ru');expect(raw).not.toContain('79991234567');expect(response.headers()['cache-control']).toContain('no-store');
 await staffDialog.getByRole('button',{name:'Взять в работу',exact:true}).click();await expect(staffDialog).toContainText('Обращение принято вами');await staffDialog.getByLabel('Ответ или внутренняя заметка').fill('Скрытая рабочая заметка');await staffDialog.getByRole('button',{name:'Внутренняя заметка',exact:true}).click();await expect(staffDialog).toContainText('Скрытая рабочая заметка');
 await staffDialog.getByLabel('Ответ или внутренняя заметка').fill('Проверьте строку EID в настройках устройства.');await staffDialog.getByRole('button',{name:'Ответить покупателю',exact:true}).click();await page.bringToFront();await expect(page.getByRole('log')).toContainText('Проверьте строку EID',{timeout:15000});await expect(page.getByRole('log')).not.toContainText('Скрытая рабочая заметка');
 await page.getByRole('button',{name:'Закрыть обращение',exact:true}).click();await page.getByRole('button',{name:'Продолжить диалог',exact:true}).click();expect((await db.supportThread.findUniqueOrThrow({where:{id:threadId}})).status).toBe('WAITING_CUSTOMER');
 await page.getByRole('button',{name:'Закрыть обращение',exact:true}).click();await page.getByRole('button',{name:'Да, закрыть',exact:true}).click();await expect(page.getByRole('log')).toContainText('Обращение закрыто покупателем');
 await login(owner,'ADMIN');const ownerPage=await owner.newPage();await ownerPage.goto(`/admin/support?thread=${threadId}`);await expect(ownerPage.getByRole('log')).toContainText('ivan@example.ru');
 expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
 expect((await page.request.post(`/api/v1/support/threads/${threadId}`,{headers:{Origin:'https://foreign.example'},data:{action:'transfer',requestKey:randomUUID()}})).status()).toBe(403);
 }finally{await other.close();await staff.close();await owner.close();}
});
test('support links an owned order and refuses another buyers order without disclosing contacts',async({page,context})=>{
 test.setTimeout(120000);const user=await login(context,'BUYER'),plan=await db.plan.create({data:{supplierPlanId:randomUUID(),name:'Тариф поддержки',durationDays:7}}),order=await db.order.create({data:{userId:user.id,totalMinor:10000,items:{create:{planId:plan.id,supplierPlanId:plan.supplierPlanId,planName:plan.name,position:0,unitPriceMinor:10000,cashPaidMinor:10000,durationDays:7,isDaily:false}}}});
 await page.goto(`/account/orders/${order.id}`);await page.getByRole('button',{name:'Вопрос по заказу',exact:true}).click();const dialog=page.getByRole('dialog');await dialog.getByRole('button',{name:'Покупка и оплата',exact:true}).click();await dialog.getByRole('button',{name:'Другой вопрос',exact:true}).click();await dialog.getByLabel('Ваш вопрос').fill('Вопрос по этому заказу');await dialog.getByRole('button',{name:'Отправить',exact:true}).click();await expect(dialog.getByRole('log')).toContainText('График поддержки пока не задан');const thread=await db.supportThread.findFirstOrThrow({where:{userId:user.id}});expect(thread.orderId).toBe(order.id);
 const outsider=await db.user.create({data:{email:`${randomUUID()}@example.test`}}),foreign=await db.order.create({data:{userId:outsider.id,totalMinor:100}});expect((await page.request.post('/api/v1/support/threads',{headers:{Origin:'http://localhost:3100'},data:{category:'PAYMENT',text:'Чужой заказ',orderId:foreign.id,requestKey:randomUUID()}})).status()).toBe(404);
});
test('lost create response retries the same durable message without creating another support thread',async({page})=>{
 test.setTimeout(120000);await page.goto('/');await page.getByRole('button',{name:'Открыть поддержку',exact:true}).click();const dialog=page.getByRole('dialog');await dialog.getByRole('button',{name:'Использование',exact:true}).click();await dialog.getByRole('button',{name:'Другой вопрос',exact:true}).click();const text=`Проверка потери ответа ${randomUUID()}`;await dialog.getByLabel('Ваш вопрос').fill(text);
 let dropped=false;await page.route('**/api/v1/support/threads',async route=>{if(route.request().method()==='POST'&&!dropped){dropped=true;const response=await route.fetch();expect(response.status()).toBe(201);await route.abort('failed');}else await route.continue();});
 await dialog.getByRole('button',{name:'Отправить',exact:true}).click();await expect(dialog.getByRole('alert')).toBeVisible();await dialog.getByRole('button',{name:'Отправить',exact:true}).click();await expect(dialog.getByRole('log')).toContainText('График поддержки пока не задан');expect(await db.supportMessage.count({where:{body:text}})).toBe(1);
});
