import { test, expect } from '@playwright/test';
import { randomBytes, randomUUID } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '../../src/generated/prisma/client';
import { hashToken } from '../../src/lib/auth/crypto';
import ExcelJS from 'exceljs';
const db=new PrismaClient({adapter:new PrismaPg({connectionString:process.env.E2E_DATABASE_URL!})});
test.afterAll(async()=>{await db.$disconnect();});
test('owner reviews cost revisions and downloads a fresh API snapshot without editing retail terms; other roles cannot read costs',async({page,context,browser})=>{
 test.setTimeout(180000);
 const owner=await db.user.create({data:{email:`${randomUUID()}@example.test`,role:'ADMIN'}}),token=randomBytes(32).toString('hex');await db.session.create({data:{userId:owner.id,tokenHash:hashToken(token),expiresAt:new Date(Date.now()+600000)}});await context.addCookies([{name:'esim_session',value:token,domain:'localhost',path:'/',httpOnly:true,sameSite:'Lax'}]);
 for(const role of ['SUPPORT','BUYER'] as const){const user=await db.user.create({data:{email:`${randomUUID()}@example.test`,role}}),st=randomBytes(32).toString('hex');await db.session.create({data:{userId:user.id,tokenHash:hashToken(st),expiresAt:new Date(Date.now()+600000)}});const other=await browser.newContext();try{await other.addCookies([{name:'esim_session',value:st,domain:'localhost',path:'/',httpOnly:true,sameSite:'Lax'}]);expect((await other.request.get('http://localhost:3100/api/admin/catalog/supplier')).status()).toBe(404);expect((await other.request.get('http://localhost:3100/api/admin/catalog/supplier/export')).status()).toBe(404);}finally{await other.close();}}
 const sku=randomUUID().replaceAll('-',''),source={channel_dataplan_id:sku,channel_dataplan_name:'Supplier test',price:'4.900',currency:'USD',status:'0',day:2,data_allowance:'500',is_daily:false,can_query:1,topup_support:0,scheduled_activation:0,time_zone:'UTC +8:00',coverages:[{country_code:'AF',telecom_operator:[]}]};
 const plan=await db.plan.create({data:{supplier:'tsim',supplierPlanId:sku,letoCode:'TEST-'+sku,name:'LETO curated name',supplierName:'Supplier test',durationDays:30,published:true,supplierActive:true,costAmount:2,costCurrency:'USD',costRevision:2,costReviewedRevision:1,lastSyncedAt:new Date(),supplierSnapshot:source,prices:{create:{currency:'RUB',amountMinor:9900,active:true}}}});
 await db.supplierCostChange.create({data:{planId:plan.id,revision:2,previousAmount:1,previousCurrency:'USD',amount:2,currency:'USD'}});
 await db.supplierCatalogSync.create({data:{actorId:owner.id,sourceAccountId:'e2e-catalog',requestKey:randomUUID(),status:'SUCCEEDED',finishedAt:new Date(Date.now()-120000),total:1,received:1,pages:1}});
 await page.setViewportSize({width:390,height:844});await page.goto('/admin/catalog');await page.getByLabel('Поиск по названию или коду').fill(sku);
 const panel=page.getByLabel('Закупочные цены TSim'),row=panel.getByRole('row').filter({hasText:sku});await expect(row.getByText('Цена изменилась',{exact:true})).toBeVisible();
 await db.plan.update({where:{id:plan.id},data:{costAmount:3,costRevision:3}});await db.supplierCostChange.create({data:{planId:plan.id,revision:3,previousAmount:2,previousCurrency:'USD',amount:3,currency:'USD'}});
 await row.getByRole('button',{name:'Проверено',exact:true}).click();await expect(panel).toContainText('Состояние изменилось',{timeout:60000});await expect(row).toContainText('2 USD → 3 USD');await row.getByRole('button',{name:'Проверено',exact:true}).click();await expect(row.getByText('Цена изменилась',{exact:true})).toHaveCount(0);
 const file=page.waitForEvent('download');await panel.getByRole('button',{name:'Скачать цены поставщика',exact:true}).click();await expect(panel).toContainText('Ожидает обработчика');
 const job=await db.supplierCatalogSync.findFirstOrThrow({where:{status:'QUEUED'}});
 execFileSync(process.execPath,['--conditions=react-server','--import','tsx','tests/helpers/run-supplier-job.ts'],{env:{...process.env,DATABASE_URL:process.env.E2E_DATABASE_URL},input:JSON.stringify({id:job.id,page:{total:1,per_page:'100',current_page:1,last_page:1,data:[source]}}),stdio:['pipe','pipe','pipe']});
 const download=await file;const workbook=new ExcelJS.Workbook();await workbook.xlsx.readFile((await download.path())!);expect(workbook.worksheets[0].getCell('F4').text).toBe('4.9');expect(workbook.worksheets[0].getCell('B4').text).toBe(sku);
 const saved=await db.plan.findUniqueOrThrow({where:{id:plan.id},include:{prices:true}});expect(saved.name).toBe('LETO curated name');expect(saved.durationDays).toBe(30);expect(saved.supplierActive).toBe(false);expect(saved.prices[0].amountMinor).toBe(9900);await expect(row).toContainText('Недоступен: новые покупки остановлены');
});
