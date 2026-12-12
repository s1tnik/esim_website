// E2E-only transport injection. Never uses the supplier network or the application database.
import { getDb } from '../../src/lib/db/client';
import { runSelectedSupplierSync } from '../../src/lib/supplier/sync';
async function main() {
  const url = new URL(process.env.DATABASE_URL!);
  if (!url.pathname.startsWith('/esim_e2e_')) throw Error('ISOLATED_E2E_DATABASE_REQUIRED');
  let input='';for await(const chunk of process.stdin)input+=chunk;
  const data=JSON.parse(input),db=getDb();
  try { await runSelectedSupplierSync(db,{baseUrl:'https://api.tsimtech.com',account:'e2e-catalog',secret:'unused',allowPurchases:false},data.id,async(sku)=>{const plan=data.page.data.find((item:{channel_dataplan_id:string})=>item.channel_dataplan_id===sku);if(!plan)throw Error('UNEXPECTED_SELECTED_SKU');return plan;}); }
  finally {await db.$disconnect();}
}
main().catch(()=>{console.error('Isolated supplier fixture failed');process.exitCode=1;});
