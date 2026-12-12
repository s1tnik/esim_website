// Build a small, explicit retail workbook from an existing verified supplier snapshot.
import fs from 'node:fs';
import assert from 'node:assert/strict';
import { validateTsimSnapshot } from '../src/lib/supplier/import-catalog';
import { retailWorkbook, readRetailWorkbook, type RetailRow } from '../src/lib/admin/catalog-workbook';
async function main() {
 const source=JSON.parse(fs.readFileSync(process.argv[2]??'', 'utf8'));
 assert.equal(source.source,'https://api.tsimtech.com');
 const pages=validateTsimSnapshot(source.pages);
 const capturedAt=new Date(source.capturedAt);assert(Number.isFinite(capturedAt.getTime()));
 const plans=pages.flatMap(page=>page.data).filter(plan=>plan.status==='1'&&!plan.scheduled_activation&&!plan.is_daily&&Number(plan.data_allowance)>0);
 const countries=[...new Set(pages.flatMap(page=>page.data.filter(plan=>plan.status==='1').flatMap(plan=>plan.coverages.map(c=>c.country_code))))].sort();
 const selected=new Map<string,{plan:typeof plans[number];countries:Set<string>}>();
 const targets=[[1024,7],[3072,15],[5120,30],[10240,30],[20480,30]];
 const counts:Record<string,number>={};
 for(const country of countries){
  const candidates=plans.filter(plan=>plan.coverages.some(c=>c.country_code===country));
  const chosen=new Set<string>(),conditions=new Set<string>();
  for(const [quota,days] of targets){
   const sorted=candidates.filter(plan=>!chosen.has(plan.channel_dataplan_id)).sort((a,b)=>{
    const score=(p:typeof plans[number])=> (p.coverages.length===1?0:1000)+Math.abs(Math.log2(Number(p.data_allowance)/quota))*100+Math.abs(p.day-days)+p.coverages.length/100;
    return score(a)-score(b)||a.channel_dataplan_id.localeCompare(b.channel_dataplan_id);
   });
   const plan=sorted.find(p=>!conditions.has(`${p.day}:${p.data_allowance}`))??sorted[0];
   if(!plan)break;
   chosen.add(plan.channel_dataplan_id);conditions.add(`${plan.day}:${plan.data_allowance}`);
   const row=selected.get(plan.channel_dataplan_id)??{plan,countries:new Set<string>()};row.countries.add(country);selected.set(plan.channel_dataplan_id,row);
  }
  counts[country]=chosen.size;
 }
 assert(Object.values(counts).every(count=>count===5),'Some countries do not have five suitable plans');
 const rows:RetailRow[]=[...selected.values()].map(({plan,countries})=>{
  const gb=Number(plan.data_allowance)/1024;
  const rub=gb<=1?399:gb<=3?699:gb<=5?999:gb<=10?1499:1999;
  return {letoCode:`PREVIEW-TSIM-${plan.channel_dataplan_id}`,supplier:'tsim',supplierPlanId:plan.channel_dataplan_id,
   coverages:[...countries].sort().map(code=>({code,operators:[]})),name:`eSIM · ${gb.toLocaleString('ru-RU')} ГБ · ${plan.day} дн.`,
   description:'Предложение для предварительного просмотра. Цена временная, покупка пока недоступна.',
   durationDays:plan.day,dataAllowanceMb:plan.data_allowance,isDaily:false,unlimited:false,amountMinor:rub*100,published:true,
   networkTypes:[],activationWindowDays:null,hotspotAllowed:null,highSpeedDailyMb:null,throttledSpeedValue:null,throttledSpeedUnit:null};
 });
 assert(rows.length<=1000);
 const workbook=await retailWorkbook(rows),parsed=await readRetailWorkbook(workbook);
 assert.equal(parsed.length,rows.length);
 for(const country of countries)assert.equal(parsed.filter(row=>row.coverages.some(c=>c.code===country)).length,5);
 const ids=new Set(rows.map(row=>row.supplierPlanId));
 // Keep raw API data, not the normalized boolean flags used by the parser.
 const raw=source.pages.flatMap((page:{data:{channel_dataplan_id:string}[]})=>page.data).filter((plan:{channel_dataplan_id:string})=>ids.has(plan.channel_dataplan_id));
 fs.writeFileSync('.local/tsim-preview-prices.xlsx',workbook,{mode:0o600});
 fs.writeFileSync('.local/tsim-preview-payload.json',JSON.stringify({capturedAt:capturedAt.toISOString(),plans:raw,workbook:workbook.toString('base64')}),{mode:0o600});
 console.log(JSON.stringify({countries:countries.length,uniquePlans:rows.length,offers:rows.reduce((n,row)=>n+row.coverages.length,0),perCountry:5,capturedAt,temporaryPricesRub:[399,699,999,1499,1999],workbookBytes:workbook.length}));
}
main().catch(error=>{console.error(error instanceof Error?error.message:'Preview preparation failed');process.exitCode=1;});
