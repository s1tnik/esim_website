import type { PrismaClient, Prisma } from "@/generated/prisma/client";
import { CheckoutError } from "./errors";
import {
  hashToken,
  newToken,
  SESSION_TTL_MS,
  validToken,
} from "@/lib/auth/crypto";
export type BuyerAccess = { userId?: string; guestSessionId?: string };
export const orderAccessWhere = (
  access: BuyerAccess,
): Prisma.OrderWhereInput => {
  const clauses: Prisma.OrderWhereInput[] = [];
  if (access.userId) clauses.push({ userId: access.userId });
  if (access.guestSessionId)
    clauses.push({
      guestSessionId: access.guestSessionId,
      guestSession: { expiresAt: { gt: new Date() } },
    });
  return { OR: clauses };
};
export async function guestSession(
  db: PrismaClient,
  token: string | undefined,
) {
  if (!token || !validToken(token)) return null;
  return db.guestSession.findFirst({
    where: { tokenHash: hashToken(token), expiresAt: { gt: new Date() } },
    select: { id: true, expiresAt: true },
  });
}
export async function createGuestSession(db: PrismaClient) {
  const token = newToken();
  const expiresAt = new Date(Date.now() + SESSION_TTL_MS);
  const row = await db.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(814372902)`;
    const now = new Date();
    const windowStart = new Date(Math.floor(now.getTime() / 600_000) * 600_000);
    const key = "checkout:guest";
    const previous = await tx.authRateLimit.findUnique({ where: { key } });
    const sameWindow =
      previous?.windowStart.getTime() === windowStart.getTime();
    if (sameWindow && previous.count >= 200)
      throw new CheckoutError("rate_limit");
    await tx.authRateLimit.upsert({
      where: { key },
      create: {
        key,
        count: 1,
        windowStart,
        expiresAt: new Date(windowStart.getTime() + 600_000),
      },
      update: {
        count: sameWindow ? { increment: 1 } : 1,
        windowStart,
        expiresAt: new Date(windowStart.getTime() + 600_000),
      },
    });
    return tx.guestSession.create({
      data: { tokenHash: hashToken(token), expiresAt },
    });
  });
  return { id: row.id, token, expiresAt };
}
