import { CONSENT_VERSION } from "./consent";
import type { PrismaClient } from "@/generated/prisma/client";
import {
  hashToken,
  hashPassword,
  LINK_TTL_MS,
  newToken,
  normalizeEmail,
  SESSION_TTL_MS,
  validToken,
  verifyPassword,
} from "./crypto";

export class AuthError extends Error {
  constructor(
    public readonly kind:
      | "rate_limit"
      | "invalid_link"
      | "invalid_credentials"
      | "reauth_required"
      | "unauthorized"
      | "resend_cooldown"
      | "invalid_code"
      | "name_required"
      | "registration_required"
      | "email_in_use",
  ) {
    super(kind);
  }
}
const userFields = { id: true, email: true, role: true } as const;

export async function throttle(
  db: PrismaClient,
  scope: string,
  email: string,
  limit: number,
) {
  const now = new Date();
  const windowStart = new Date(
    Math.floor(now.getTime() / LINK_TTL_MS) * LINK_TTL_MS,
  );
  const expiresAt = new Date(windowStart.getTime() + LINK_TTL_MS);
  await db.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(814372901)`;
    for (const [key, max] of [
      [`${scope}:${hashToken(email)}`, limit],
      [`global:${scope}`, 100],
    ] as const) {
      const previous = await tx.authRateLimit.findUnique({ where: { key } });
      const currentWindow =
        previous?.windowStart.getTime() === windowStart.getTime();
      if (currentWindow && previous.count >= max)
        throw new AuthError("rate_limit");
      await tx.authRateLimit.upsert({
        where: { key },
        create: { key, count: 1, windowStart, expiresAt },
        update: {
          count: currentWindow ? { increment: 1 } : 1,
          windowStart,
          expiresAt,
        },
      });
    }
    await tx.authRateLimit.deleteMany({ where: { expiresAt: { lt: now } } });
    await tx.loginChallenge.deleteMany({ where: { expiresAt: { lt: now } } });
  });
}

export async function requestLogin(
  db: PrismaClient,
  email: string,
  send: (email: string, token: string) => Promise<void>,
) {
  email = normalizeEmail(email);
  await throttle(db, "mail", email, 3);
  const token = newToken();
  const expiresAt = new Date(Date.now() + LINK_TTL_MS);
  const challenge = await db.loginChallenge.create({
    data: { tokenHash: hashToken(token), email, expiresAt },
  });
  try {
    await send(email, token);
  } catch {
    await db.loginChallenge.deleteMany({ where: { id: challenge.id } });
    throw new Error("MAIL_UNAVAILABLE");
  }
  // Never return the bearer token to the unauthenticated HTTP caller.
  return { expiresAt };
}

export async function previewLogin(db: PrismaClient, token: string) {
  if (!validToken(token)) throw new AuthError("invalid_link");
  const challenge = await db.loginChallenge.findFirst({
    where: {
      tokenHash: hashToken(token),
      consumedAt: null,
      expiresAt: { gt: new Date() },
    },
    select: { email: true },
  });
  if (!challenge) throw new AuthError("invalid_link");
  const existing = await db.user.findUnique({
    where: { email: challenge.email },
    select: { id: true },
  });
  return { email: challenge.email, isNewAccount: !existing };
}

export async function verifyLogin(
  db: PrismaClient,
  token: string,
  previousSession?: string,
  profile?: { name?: string; marketing?: boolean; requireName?: boolean },
) {
  if (!validToken(token)) throw new AuthError("invalid_link");
  const now = new Date();
  const sessionToken = newToken();
  const expiresAt = new Date(now.getTime() + SESSION_TTL_MS);
  const user = await db.$transaction(async (tx) => {
    // updateMany locks the row. Concurrent consumers cannot both create sessions.
    const consumed = await tx.loginChallenge.updateMany({
      where: {
        tokenHash: hashToken(token),
        consumedAt: null,
        expiresAt: { gt: now },
      },
      data: { consumedAt: now },
    });
    if (consumed.count !== 1) throw new AuthError("invalid_link");
    const challenge = await tx.loginChallenge.findUniqueOrThrow({
      where: { tokenHash: hashToken(token) },
    });
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`registration:${challenge.email}`}, 0))`;
    const existing = await tx.user.findUnique({ where: { email: challenge.email }, select: { id: true } });
    if (!existing && profile?.requireName && (profile.name?.trim().length ?? 0) > 100) throw new AuthError('name_required');
    const user = await tx.user.upsert({
      where: { email: challenge.email }, update: {},
      create: { email: challenge.email, ...(profile?.requireName ? { name: profile.name?.trim() || null, marketingSubscribed: Boolean(profile.marketing), marketingConsentAt: new Date(), marketingConsentVersion: CONSENT_VERSION } : {}) },
      select: userFields,
    });
    if (!existing && profile?.requireName) await tx.consentEvent.create({ data: { userId: user.id, enabled: Boolean(profile.marketing), version: CONSENT_VERSION } });
    await tx.order.updateMany({
      where: { channel: "WEBSITE", userId: null, buyerEmail: user.email },
      data: { userId: user.id, guestSessionId: null },
    });
    await tx.session.create({
      data: {
        userId: user.id,
        tokenHash: hashToken(sessionToken),
        expiresAt,
        emailVerifiedAt: now,
      },
    });
    if (previousSession && validToken(previousSession))
      await tx.session.deleteMany({
        where: { tokenHash: hashToken(previousSession) },
      });
    await tx.session.deleteMany({ where: { expiresAt: { lt: now } } });
    return user;
  });
  return { user, token: sessionToken, expiresAt };
}

export async function sessionInfo(db: PrismaClient, token: string | undefined) {
  if (!token || !validToken(token)) return null;
  const session = await db.session.findUnique({
    where: { tokenHash: hashToken(token) },
    select: {
      id: true,
      expiresAt: true,
      emailVerifiedAt: true,
      user: { select: userFields },
    },
  });
  return session && session.expiresAt > new Date() ? session : null;
}
export async function sessionUser(db: PrismaClient, token: string | undefined) {
  return (await sessionInfo(db, token))?.user ?? null;
}
export async function revokeSession(
  db: PrismaClient,
  token: string | undefined,
) {
  if (token && validToken(token))
    await db.session.deleteMany({ where: { tokenHash: hashToken(token) } });
}

export async function passwordLogin(
  db: PrismaClient,
  email: string,
  password: string,
  previousSession?: string,
) {
  email = normalizeEmail(email);
  await throttle(db, "password", email, 5);
  const user = await db.user.findUnique({
    where: { email },
    select: { ...userFields, passwordHash: true },
  });
  const valid = await verifyPassword(password, user?.passwordHash ?? null);
  if (!user || !valid) throw new AuthError("invalid_credentials");
  const token = newToken();
  const expiresAt = new Date(Date.now() + SESSION_TTL_MS);
  await db.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM "User" WHERE id = ${user.id}::uuid FOR UPDATE`;
    const fresh = await tx.user.findUniqueOrThrow({
      where: { id: user.id },
      select: { passwordHash: true },
    });
    if (fresh.passwordHash !== user.passwordHash)
      throw new AuthError("invalid_credentials");
    await tx.order.updateMany({
      where: { channel: "WEBSITE", userId: null, buyerEmail: user.email },
      data: { userId: user.id, guestSessionId: null },
    });
    await tx.session.create({
      data: { userId: user.id, tokenHash: hashToken(token), expiresAt },
    });
    if (previousSession && validToken(previousSession))
      await tx.session.deleteMany({
        where: { tokenHash: hashToken(previousSession) },
      });
  });
  return {
    user: { id: user.id, email: user.email, role: user.role },
    token,
    expiresAt,
  };
}

export async function setPassword(
  db: PrismaClient,
  sessionToken: string | undefined,
  password: string,
  currentPassword?: string,
) {
  const session = await sessionInfo(db, sessionToken);
  if (!session) throw new AuthError("unauthorized");
  await throttle(db, "set-password", session.user.email, 5);
  const user = await db.user.findUniqueOrThrow({
    where: { id: session.user.id },
    select: { passwordHash: true },
  });
  const recentlyVerified =
    session.emailVerifiedAt &&
    session.emailVerifiedAt.getTime() > Date.now() - 15 * 60_000;
  if (
    !recentlyVerified &&
    (!user.passwordHash ||
      !currentPassword ||
      !(await verifyPassword(currentPassword, user.passwordHash)))
  )
    throw new AuthError("reauth_required");
  const passwordHash = await hashPassword(password);
  await db.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM "User" WHERE id = ${session.user.id}::uuid FOR UPDATE`;
    // Re-check the session after taking the user lock (another reset may have revoked it).
    const active = await tx.session.findFirst({
      where: { id: session.id, expiresAt: { gt: new Date() } },
    });
    const fresh = await tx.user.findUniqueOrThrow({
      where: { id: session.user.id },
      select: { passwordHash: true },
    });
    if (!active || fresh.passwordHash !== user.passwordHash)
      throw new AuthError("reauth_required");
    await tx.user.update({
      where: { id: session.user.id },
      data: { passwordHash },
    });
    await tx.session.deleteMany({
      where: { userId: session.user.id, id: { not: session.id } },
    });
    await tx.session.update({
      where: { id: session.id },
      data: { emailVerifiedAt: null },
    });
    await tx.loginChallenge.deleteMany({
      where: { email: session.user.email },
    });
    await tx.auditLog.create({
      data: {
        actorId: session.user.id,
        action: "password.updated",
        entityType: "User",
        entityId: session.user.id,
      },
    });
  });
}
