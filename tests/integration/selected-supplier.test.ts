import { before, after, beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { config } from 'dotenv';
import { Client } from 'pg';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '../../src/generated/prisma/client';
import { runSelectedSupplierSync } from '../../src/lib/supplier/sync';
import { supplierCatalogView, supplierExportRows } from '../../src/lib/supplier/admin';
config({path:['.env.local','.env'],quiet:true});
const name='esim_selected_'+randomUUID().replaceAll('-',''),url=new URL(process.env.TEST_DATABASE_URL!),admin=new Client({connectionString:url.toString()});url.pathname='/'+name;
let db:PrismaClient,created=false;
before(async()=>{await admin.connect();await admin.query(`CREATE DATABASE "${name}"`);created=true;execFileSync(process.execPath,['node_modules/prisma/build/index.js','migrate','deploy'],{env:{...process.env,DATABASE_URL:url.toString()},stdio:'pipe'});db=new PrismaClient({adapter:new PrismaPg({connectionString:url.toString()})});});
after(async()=>{await db?.$disconnect();if(created)await admin.query(`DROP DATABASE "${name}" WITH (FORCE)`);await admin.end();});
beforeEach(async()=>{await db.plan.updateMany({data:{letoCode:null}});});
const settings={baseUrl:'https://api.tsimtech.com',account:'selected-test',secret:'unused',allowPurchases:true};
const raw=(sku:string,price='2.000')=>({channel_dataplan_id:sku,channel_dataplan_name:'Supplier',price,currency:'USD',status:'1',day:7,data_allowance:'1024',is_daily:false,can_query:1,topup_support:0,scheduled_activation:0,time_zone:'UTC',coverages:[{country_code:'AF',telecom_operator:[]}]});
async function fixture(count=1){const owner=await db.user.create({data:{email:`${randomUUID()}@example.test`,role:'ADMIN'}}),prefix='SEL-'+randomUUID();const plans=[];for(let i=0;i<count;i++)plans.push(await db.plan.create({data:{supplier:'tsim',supplierPlanId:randomUUID().replaceAll('-',''),letoCode:prefix+'-'+i,name:'LETO preserved',durationDays:30,dataAllowanceMb:9000,published:true,supplierActive:true,costAmount:1,costCurrency:'USD',costRevision:1,costReviewedRevision:1,prices:{create:{currency:'RUB',amountMinor:4242,active:true}}}}));return{owner,plans,prefix};}
async function job(actorId:string){return db.supplierCatalogSync.create({data:{actorId,sourceAccountId:settings.account,requestKey:randomUUID()}});}
test('selected refresh reads only curated SKUs, paginates ten rows and never changes retail prices or conditions',async()=>{
 const {owner,plans,prefix}=await fixture(12),hidden=await db.plan.create({data:{supplier:'tsim',supplierPlanId:randomUUID().replaceAll('-',''),name:'Unselected',durationDays:7,costAmount:9,costCurrency:'USD'}}),seen:string[]=[];
 const queued=await job(owner.id);await runSelectedSupplierSync(db,settings,queued.id,async sku=>{seen.push(sku);return{...raw(sku),status:sku===plans[0].supplierPlanId?'0':'1'};});
 assert.equal((await db.supplierCatalogSync.findUniqueOrThrow({where:{id:queued.id}})).status,'SUCCEEDED');assert.equal(seen.length,12);assert(!seen.includes(hidden.supplierPlanId));
 for(const plan of plans){const row=await db.plan.findUniqueOrThrow({where:{id:plan.id},include:{prices:true}});assert.equal(row.costAmount?.toString(),'2');assert.equal(row.name,'LETO preserved');assert.equal(row.durationDays,30);assert.equal(row.prices[0].amountMinor,4242);}
 assert.equal((await db.plan.findUniqueOrThrow({where:{id:plans[0].id}})).supplierActive,false);
 const first=await supplierCatalogView(db,owner.id,{q:prefix}),second=await supplierCatalogView(db,owner.id,{q:prefix,page:2});assert.equal(first.pageSize,10);assert.equal(first.rows.length,10);assert.equal(second.rows.length,2);assert.equal((await supplierExportRows(db,owner.id,{q:prefix})).rows.length,12);
});
test('missing or mismatched selected responses never publish partial price or availability updates',async()=>{
 const {owner,plans}=await fixture(2);
 for(const invalid of ['missing','identity']){const queued=await job(owner.id);await runSelectedSupplierSync(db,settings,queued.id,async sku=>{if(sku===plans[1].supplierPlanId){if(invalid==='missing')throw Error('Missing provider response');return raw(randomUUID().replaceAll('-',''));}return{...raw(sku,'3.000'),status:'0'};});assert.equal((await db.supplierCatalogSync.findUniqueOrThrow({where:{id:queued.id}})).status,'FAILED');for(const plan of plans){const row=await db.plan.findUniqueOrThrow({where:{id:plan.id}});assert.equal(row.costAmount?.toString(),'1');assert.equal(row.supplierActive,true);}}
});
test('changed selection or revoked owner prevents committing a stale selected snapshot',async()=>{
 for(const mutation of ['selection','role']){const {owner,plans}=await fixture();const queued=await job(owner.id);await runSelectedSupplierSync(db,settings,queued.id,async sku=>{if(mutation==='selection')await db.plan.update({where:{id:plans[0].id},data:{letoCode:null}});else await db.user.update({where:{id:owner.id},data:{role:'SUPPORT'}});return raw(sku,'5.000');});assert.equal((await db.supplierCatalogSync.findUniqueOrThrow({where:{id:queued.id}})).status,'FAILED');assert.equal((await db.plan.findUniqueOrThrow({where:{id:plans[0].id}})).costAmount?.toString(),'1');await db.plan.updateMany({data:{letoCode:null}});}
});
