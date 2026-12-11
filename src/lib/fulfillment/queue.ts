import { randomUUID } from 'node:crypto';
import type { Outbox, PrismaClient } from '@/generated/prisma/client';
export async function claimJob(db: PrismaClient, topic: string, aggregateId?: string) {
  const lockToken = randomUUID();
  const rows = await db.$queryRaw<Outbox[]>`
    WITH candidate AS (
      SELECT id FROM "Outbox"
      WHERE topic = ${topic} AND "availableAt" <= now()
        AND (${aggregateId ?? null}::uuid IS NULL OR "aggregateId" = ${aggregateId ?? null}::uuid)
        AND (status = 'PENDING' OR (status = 'RUNNING' AND "lockedUntil" < now()))
      ORDER BY "availableAt", "createdAt" FOR UPDATE SKIP LOCKED LIMIT 1
    )
    UPDATE "Outbox" j SET status = 'RUNNING', attempts = attempts + 1,
      "lockedUntil" = now() + interval '2 minutes', "lockToken" = ${lockToken}::uuid
    FROM candidate c WHERE j.id = c.id RETURNING j.*`;
  return rows[0] ?? null;
}
export async function completeJob(db: PrismaClient, job: Outbox) {
  await db.outbox.updateMany({ where: { id: job.id, lockToken: job.lockToken, status: 'RUNNING' }, data: { status: 'COMPLETED', completedAt: new Date(), lockedUntil: null, lockToken: null, lastErrorCode: null } });
}
export async function retryJob(db: PrismaClient, job: Outbox, code: string, delayMs = 30_000) {
  await db.outbox.updateMany({ where: { id: job.id, lockToken: job.lockToken, status: 'RUNNING' }, data: { status: job.attempts >= 20 ? 'FAILED' : 'PENDING', availableAt: new Date(Date.now() + delayMs), lockedUntil: null, lockToken: null, lastErrorCode: code } });
}
