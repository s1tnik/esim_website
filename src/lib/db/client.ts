import 'server-only';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '@/generated/prisma/client';

const globalDb = globalThis as unknown as { esimDb?: PrismaClient };

export function getDb(): PrismaClient {
  if (globalDb.esimDb) return globalDb.esimDb;
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) throw new Error('DATABASE_URL is not configured');
  const adapter = new PrismaPg({ connectionString, max: 5, connectionTimeoutMillis: 5_000 });
  const db = new PrismaClient({ adapter, log: [] });
  globalDb.esimDb = db;
  return db;
}
