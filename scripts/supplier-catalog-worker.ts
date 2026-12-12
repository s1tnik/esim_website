import { config } from 'dotenv';
import { setTimeout as sleep } from 'node:timers/promises';
import { getDb } from '../src/lib/db/client';
import { supplierSyncSettings } from '../src/lib/supplier/http';
import { runSelectedSupplierSync } from '../src/lib/supplier/sync';
config({ path: ['.env.local','.env'], quiet: true });
let stopping = false;
process.on('SIGTERM', () => { stopping = true; }); process.on('SIGINT', () => { stopping = true; });
async function main() {
  const db = getDb();
  console.log('TSim catalogue worker: read-only API requests, no purchases.');
  try {
    while (!stopping) {
      let worked = false;
      if (process.env.TSIM_CATALOG_SYNC_ENABLED === 'true') worked = await runSelectedSupplierSync(db, supplierSyncSettings());
      if (process.argv.includes('--once')) break;
      if (!worked) await sleep(3000);
    }
  } finally { await db.$disconnect(); }
}
main().catch(() => { console.error('Supplier catalogue worker stopped; details and credentials hidden.'); process.exitCode = 1; });
