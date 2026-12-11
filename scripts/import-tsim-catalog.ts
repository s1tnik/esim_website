import { config } from 'dotenv';
import { readFile } from 'node:fs/promises';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '../src/generated/prisma/client';
import { parseTsimCatalogPage } from '../src/lib/supplier/catalog';
import { importTsimCatalogSnapshot } from '../src/lib/supplier/import-catalog';
import { ZodError } from 'zod';
config({ path: ['.env.local', '.env'], quiet: true });
async function main() {
  const filename = process.argv[2];
  if (!filename || filename.startsWith('--')) throw new Error('FILE_REQUIRED');
  const envelope = JSON.parse(await readFile(filename, 'utf8'));
  const rawPages: unknown[] = envelope.pages ?? (envelope.code === 1 ? [envelope.result] : []);
  if (!rawPages.length || (envelope.pages && envelope.source !== 'https://api.tsimtech.com')) throw new Error('SUPPLIER_RESPONSE_NOT_SUCCESSFUL');
  // Validate every page before the first transaction; partial snapshots never prune the inventory.
  const pages = rawPages.map(parseTsimCatalogPage);
  const ids = pages.flatMap(page => page.data.map(plan => plan.channel_dataplan_id));
  if (new Set(ids).size !== ids.length) throw new Error('DUPLICATE_SUPPLIER_PLAN');
  if (envelope.pages && (pages.length !== pages[0].last_page || ids.length !== pages[0].total || pages.some((page, index) => page.current_page !== index + 1 || page.total !== pages[0].total || page.per_page !== pages[0].per_page))) throw new Error('INCOMPLETE_SUPPLIER_SNAPSHOT');
  console.log(JSON.stringify({ pages: pages.length, plans: ids.length, total: pages[0].total, apply: process.argv.includes('--apply') }));
  if (!process.argv.includes('--apply')) return;
  if (!process.env.DATABASE_URL) throw new Error('DATABASE_REQUIRED');
  const db = new PrismaClient({ adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL }), log: [] });
  try { console.log(JSON.stringify(await importTsimCatalogSnapshot(db, rawPages))); }
  finally { await db.$disconnect(); }
}
main().catch(error => {
  if (error instanceof ZodError) console.error(JSON.stringify({ invalidFields: error.issues.slice(0, 10).map(issue => ({ path: issue.path, code: issue.code })) }));
  if (error instanceof Error && 'code' in error) console.error(JSON.stringify({ databaseError: String(error.code) }));
  console.error('TSim import failed. Check snapshot format and database configuration. No retail prices are generated.');
  process.exitCode = 1;
});
