import {test,expect} from '@playwright/test';
import {mkdir} from 'node:fs/promises';
import {randomBytes,randomUUID} from 'node:crypto';
import {PrismaPg} from '@prisma/adapter-pg';
import {PrismaClient} from '../../src/generated/prisma/client';
import {hashToken} from '../../src/lib/auth/crypto';
import {CredentialVault,credentialContext} from '../../src/lib/fulfillment/credentials';
const db=new PrismaClient({adapter:new PrismaPg({connectionString:process.env.E2E_DATABASE_URL!})});
test.afterAll(async()=>{await db.$disconnect();});
test('reference pages stay within the viewport and preserve their navigation on phone, tablet and desktop',async({page})=>{
 test.setTimeout(180000);await mkdir('.local/qa/design',{recursive:true});
 const errors:string[]=[];page.on('pageerror',error=>errors.push(error.message));
 for(const width of [360,390,768,1024,1280,1440]){
  await page.setViewportSize({width,height:1000});
  for(const [name,path] of [['home','/'],['purchase','/countries/eg'],['faq','/help/faq'],['installation','/help/installation']]){
   const response=await page.goto(path);expect(response?.status()).toBe(200);await expect(page.locator('main h1:visible')).toHaveCount(1);
   const fits=await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth);if(!fits)console.log(JSON.stringify(await page.evaluate(()=>[...document.querySelectorAll('main *')].map(e=>({tag:e.tagName,cls:e.className,right:Math.round(e.getBoundingClientRect().right),text:e.textContent?.slice(0,50)})).filter(e=>e.right>innerWidth))));
   expect(fits,`${name} at ${width}px`).toBe(true);
   if(width===390||width===1440)await page.screenshot({path:`.local/qa/design/${name}-final-${width}.png`,fullPage:true});
  }
 }
 await page.goto('/help/faq');const popular=page.getByRole('complementary').filter({has:page.getByRole('heading',{name:'Популярные вопросы',exact:true})});
 await popular.getByRole('link',{name:/поддерживает ли/}).click();await expect(page.locator('#compatibility')).toHaveAttribute('open','');
 await page.goto('/help/installation');await page.getByRole('navigation',{name:'Выберите устройство'}).getByRole('button',{name:'Samsung',exact:true}).click();
 await expect(page.getByRole('heading',{name:'Как установить eSIM: Samsung',exact:true})).toBeVisible();await expect(page.getByRole('navigation',{name:'Выберите устройство'})).toBeHidden();
 await page.getByRole('button',{name:'Выбрать другое устройство',exact:true}).click();await expect(page.getByRole('navigation',{name:'Выберите устройство'})).toBeVisible();expect(errors).toEqual([]);
});

test('receipt layout follows actual order state and never invents delivery or activation fields',async({page,context})=>{
 test.setTimeout(120000);await mkdir('.local/qa/design',{recursive:true});
 const email=`layout-${randomUUID()}@example.test`,user=await db.user.create({data:{email}}),token=randomBytes(32).toString('hex');
 await db.session.create({data:{userId:user.id,tokenHash:hashToken(token),expiresAt:new Date(Date.now()+600000)}});await context.addCookies([{name:'esim_session',value:token,domain:'localhost',path:'/',httpOnly:true,sameSite:'Lax'}]);
 const plan=await db.plan.create({data:{supplierPlanId:randomUUID(),name:'Тариф макета',durationDays:7}});
 const order=await db.order.create({data:{userId:user.id,buyerEmail:email,totalMinor:55000,status:'PENDING_PAYMENT',items:{create:{planId:plan.id,supplierPlanId:plan.supplierPlanId,planName:'Купленный тариф',position:0,unitPriceMinor:55000,cashPaidMinor:55000,durationDays:7,isDaily:false}}},include:{items:true}});
 await page.goto(`/orders/${order.id}`);await expect(page.getByRole('heading',{name:'Спасибо за покупку!',exact:true})).toHaveCount(0);await expect(page.getByText('Ожидает оплаты',{exact:true})).toBeVisible();
 const itemId=order.items[0].id,vault=new CredentialVault({v1:Buffer.alloc(32,7)},'v1'),encrypted=vault.encrypt({lpa:'LPA:1$example.invalid$layout-only',iosInstallUrl:null,androidInstallUrl:null,mode:'mock'},credentialContext(itemId,'mock','test'));
 await db.esim.create({data:{orderItemId:itemId,supplier:'mock',supplierAccountId:'test',deviceId:randomUUID(),credentialsEncrypted:encrypted.bytes,encryptionKeyVersion:encrypted.version}});
 await db.order.update({where:{id:order.id},data:{status:'DELIVERED',paidAt:new Date()}});
 for(const width of [1440,390]){await page.setViewportSize({width,height:1000});await page.reload();await expect(page.getByRole('heading',{name:'Спасибо за покупку!',exact:true})).toBeVisible();await expect(page.getByRole('heading',{name:'Перед поездкой',exact:true})).toBeVisible();await expect(page.getByRole('link',{name:'Открыть eSIM · Купленный тариф',exact:true})).toBeVisible();expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);await page.screenshot({path:`.local/qa/design/receipt-final-${width}.png`,fullPage:true});}
 await expect(page.getByText('Мы отправили',{exact:false})).toHaveCount(0);await expect(page.getByText('Активировать до',{exact:true})).toHaveCount(0);
});
