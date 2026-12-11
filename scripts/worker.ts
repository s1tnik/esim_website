import {cleanupSupportThreads,prepareSupportPrivacy} from '../src/lib/support/cleanup';
import {processSupportNotification} from '../src/lib/support/notifications';
import {sendSupportNotification} from '../src/lib/support/mail';
import {supportEnabled} from '../src/lib/support/service';
import path from 'node:path';
import { provisionMockMarketUnit, deliverMockMarketOrder } from '../src/lib/marketplaces/mock-worker';
import { LocalMarketGateway } from '../src/lib/marketplaces/mock-gateway';
import { requireMarketSimulation } from '../src/lib/marketplaces/simulation';
import { expireUnstartedOrders } from '../src/lib/checkout/cancel';
import { processRefund } from '../src/lib/payments/refunds';
import { paymentGateway } from '../src/lib/payments/runtime';
import { config } from 'dotenv';
import { setTimeout as sleep } from 'node:timers/promises';
import { getDb } from '../src/lib/db/client';
import { credentialVault } from '../src/lib/fulfillment/credentials';
import { fulfillmentSupplier } from '../src/lib/fulfillment/tsim-adapter';
import { processFulfillment } from '../src/lib/fulfillment/service';
import { processEsimMail } from '../src/lib/fulfillment/mail';
config({ path: ['.env.local', '.env'], quiet: true });
let stopping = false;
process.on('SIGTERM', () => { stopping = true; });
process.on('SIGINT', () => { stopping = true; });
async function main() {
  const db = getDb(), vault = credentialVault(), supplier = !process.env.SUPPLIER_MODE || process.env.SUPPLIER_MODE === 'disabled' ? null : fulfillmentSupplier();
  console.log(`Worker started: ${!supplier ? 'procurement disabled, mail only' : supplier.supplier === 'mock' ? 'local simulator' : 'TSim sandbox'}. No live-money jobs are processed.`);
  try {
    let market = null; try { requireMarketSimulation(); market = new LocalMarketGateway(db); } catch { /* Local-only simulation is opt-in. */ }
    if (market) console.log('Marketplace local simulator enabled. Only mock profiles and a local receipt journal are used.');
    let processed = 0, nextCleanup = 0, nextSupportCleanup = 0;
    if(supportEnabled())await prepareSupportPrivacy(db);
    let gateway = null; try { gateway = paymentGateway(); } catch { /* The unconfigured Ozon adapter is not replaced with a simulator. */ }
    while (!stopping) {
      if (Date.now() >= nextCleanup) { await expireUnstartedOrders(db); nextCleanup = Date.now() + 60_000; }
      if(supportEnabled() && Date.now() >= nextSupportCleanup){await cleanupSupportThreads(db, process.env.SUPPORT_PURGE_JOURNAL || path.join(process.cwd(),'.local','support-purges.jsonl'));nextSupportCleanup=Date.now()+86400000;}
      const supportNotification = supportEnabled() && process.env.SUPPORT_NOTIFY_EMAIL ? await processSupportNotification(db,sendSupportNotification) : false;
      const fulfillment = supplier ? await processFulfillment(db, supplier, vault) : false;
      const mail = await processEsimMail(db, vault);
      const refund = gateway ? await processRefund(db, gateway) : false;
      const marketProvision = market ? await provisionMockMarketUnit(db, vault) : false;
      const marketDelivery = market ? await deliverMockMarketOrder(db, vault, market) : false;
      if (supportNotification || fulfillment || mail || refund || marketProvision || marketDelivery) processed++;
      if (process.argv.includes('--once') && (!supportNotification && !fulfillment && !mail && !refund && !marketProvision && !marketDelivery || processed >= 100)) break;
      if (!supportNotification && !fulfillment && !mail && !refund && !marketProvision && !marketDelivery) await sleep(2000);
    }
  } finally { await db.$disconnect(); }
}
main().catch(() => { console.error('Worker stopped: configuration or database unavailable. Credentials and payloads are omitted.'); process.exitCode = 1; });
