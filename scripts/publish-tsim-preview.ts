// One-off, owner-authorized preview publication. Reads a prepared payload from stdin.
import fs from 'node:fs';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { getDb } from '../src/lib/db/client';
import { applyTsimCatalogPage } from '../src/lib/supplier/import-catalog';
import { stageCatalog, publishCatalog } from '../src/lib/admin/catalog-service';
import { readRetailWorkbook } from '../src/lib/admin/catalog-workbook';
import { publicPlans } from '../src/lib/catalog/database';
async function main(){
 assert(process.argv.includes('--apply'),'Explicit --apply required');
 assert.equal(process.env.PAYMENTS_MODE,'disabled');assert.equal(process.env.TSIM_ALLOW_PURCHASES,'false');
 assert.equal(process.env.CATALOG_PRICES_TEMPORARY,'true');
 const payload=JSON.parse(fs.readFileSync(0,'utf8')),workbook=Buffer.from(payload.workbook,'base64');
 const rows=await readRetailWorkbook(workbook),capturedAt=new Date(payload.capturedAt);
 assert(Number.isFinite(capturedAt.getTime())&&capturedAt<=new Date());
 assert(rows.length>0&&rows.length<=1000);
 const ids=new Set(rows.map(row=>row.supplierPlanId));
 assert.equal(ids.size,rows.length);assert.equal(payload.plans.length,rows.length);
 for(const row of rows){
  assert.equal(row.supplier,'tsim');assert.equal(row.letoCode,`PREVIEW-TSIM-${row.supplierPlanId}`);
  assert(payload.plans.some((plan:{channel_dataplan_id:string;coverages:{country_code:string}[]})=>plan.channel_dataplan_id===row.supplierPlanId&&row.coverages.every(c=>plan.coverages.some(s=>s.country_code===c.code))));
 }
 const counts=new Map<string,number>();for(const row of rows)for(const c of row.coverages)counts.set(c.code,(counts.get(c.code)??0)+1);
 assert([...counts.values()].every(count=>count===5));
 const db=getDb();
 try{
  const owner=await db.user.findUniqueOrThrow({where:{email:'slava2261812@gmail.com'},select:{id:true,role:true}});assert.equal(owner.role,'ADMIN');
  const checksum=createHash('sha256').update(workbook).digest('hex');
  const filename='TSim preview - five per country.xlsx';
  const replay=await db.catalogVersion.findFirst({where:{filename,checksum,status:'PUBLISHED'},select:{id:true}});
  if(replay){console.log(JSON.stringify({alreadyPublished:true,versionId:replay.id}));return;}
  await db.$transaction(async tx=>{
   await tx.$executeRaw`SELECT pg_advisory_xact_lock(814372904)`;
   const existing=await tx.plan.findMany({where:{supplier:'tsim',supplierPlanId:{in:[...ids]}},select:{letoCode:true,published:true}});
   assert(existing.every(plan=>!plan.published&&!plan.letoCode),'Existing retail offers must not be overwritten by preview seed');
   assert.equal((await tx.user.findUniqueOrThrow({where:{id:owner.id},select:{role:true}})).role,'ADMIN');
   await applyTsimCatalogPage(tx,{total:payload.plans.length,per_page:payload.plans.length,current_page:1,last_page:1,data:payload.plans});
   await tx.plan.updateMany({where:{supplier:'tsim',supplierPlanId:{in:[...ids]}},data:{lastSyncedAt:capturedAt}});
   await tx.auditLog.create({data:{actorId:owner.id,action:'supplier.catalog.preview-selected',entityType:'Supplier',entityId:'tsim'}});
  },{timeout:120000});
  const staged=await stageCatalog(db,owner.id,workbook,filename);await publishCatalog(db,owner.id,staged.versionId);
  const visible=await publicPlans(db);
  const verified=await db.plan.findMany({where:{supplier:'tsim',supplierPlanId:{in:[...ids]},published:true,supplierActive:true,prices:{some:{active:true,currency:'RUB'}}},select:{coverages:{select:{countryCode:true}}}});
  assert.equal(verified.length,rows.length);
  const actual=new Map<string,number>();for(const plan of verified)for(const c of plan.coverages)actual.set(c.countryCode,(actual.get(c.countryCode)??0)+1);
  assert.equal(actual.size,counts.size);for(const [country,count]of actual)assert.equal(count,5,country);
  console.log(JSON.stringify({versionId:staged.versionId,countries:actual.size,uniquePlans:verified.length,offers:[...actual.values()].reduce((a,b)=>a+b,0),publicPlans:visible.length,capturedAt,temporaryPrices:true}));
 }finally{await db.$disconnect();}
}
main().catch(error=>{console.error(error instanceof Error?error.message:'Preview publication failed');process.exitCode=1;});
