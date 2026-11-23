import { randomUUID } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { config } from 'dotenv';
import { Client } from 'pg';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '../src/generated/prisma/client';
import assert from 'node:assert/strict';

config({ path: ['.env.local', '.env'], quiet: true });

async function main() {
  // This check belongs to the local Compose environment and touches only its own disposable DBs.
  const port = process.env.POSTGRES_PORT ?? '5432';
  const admin = new Client({ connectionString: `postgresql://esim:esim_local_only@localhost:${port}/postgres` });
  const suffix = randomUUID().replaceAll('-', '');
  const sourceName = `esim_backup_${suffix}`;
  const restoredName = `esim_restore_${suffix}`;
  const created: string[] = [];
  let db: PrismaClient | undefined;
  let restored: Client | undefined;
  try {
    await admin.connect();
    for (const name of [sourceName, restoredName]) {
      await admin.query(`CREATE DATABASE "${name}"`);
      created.push(name);
    }
    const sourceUrl = `postgresql://esim:esim_local_only@localhost:${port}/${sourceName}`;
    execFileSync(process.execPath, ['node_modules/prisma/build/index.js', 'migrate', 'deploy'], {
      env: { ...process.env, DATABASE_URL: sourceUrl }, stdio: 'pipe',
    });
    db = new PrismaClient({ adapter: new PrismaPg({ connectionString: sourceUrl }), log: [] });
    const user = await db.user.create({ data: { email: 'backup-check@example.test' } });
    const order = await db.order.create({ data: { userId: user.id, totalMinor: 59000 } });
    await db.outbox.create({ data: { dedupKey: `test:${order.id}`, topic: 'backup-test', aggregateId: order.id } });
    const dump = execFileSync('docker', ['compose', 'exec', '-T', 'db', 'pg_dump', '-U', 'esim', '-d', sourceName, '-Fc', '--no-owner', '--no-acl'], { maxBuffer: 16 * 1024 * 1024, stdio: ['pipe', 'pipe', 'pipe'] });
    execFileSync('docker', ['compose', 'exec', '-T', 'db', 'pg_restore', '-U', 'esim', '-d', restoredName, '--exit-on-error', '--no-owner', '--no-acl'], { input: dump, stdio: ['pipe', 'pipe', 'pipe'] });
    restored = new Client({ connectionString: `postgresql://esim:esim_local_only@localhost:${port}/${restoredName}` });
    await restored.connect();
    const rows = await restored.query('SELECT u.email, o."totalMinor", j.topic FROM "User" u JOIN "Order" o ON o."userId" = u.id JOIN "Outbox" j ON j."aggregateId" = o.id');
    assert.deepEqual(rows.rows, [{ email: 'backup-check@example.test', totalMinor: 59000, topic: 'backup-test' }]);
    const migrations = await restored.query('SELECT count(*)::int AS count FROM "_prisma_migrations" WHERE finished_at IS NOT NULL');
    assert.equal(migrations.rows[0].count, 3);
    console.log('Backup restored successfully: schema, migrations, buyer, order and outbox checked.');
  } finally {
    await db?.$disconnect();
    await restored?.end();
    for (const name of created.reverse()) await admin.query(`DROP DATABASE "${name}" WITH (FORCE)`);
    await admin.end();
  }
}

main().catch(() => {
  console.error('Local backup verification failed. Check that the project Compose database is running and POSTGRES_PORT matches.');
  process.exitCode = 1;
});
