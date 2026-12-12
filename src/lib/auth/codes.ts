import { createHmac, randomInt, randomUUID, timingSafeEqual } from 'node:crypto';
import type { PrismaClient, Prisma, EmailCodePurpose } from '@/generated/prisma/client';
import { AuthError, throttle } from './service';
import { hashToken, newToken, normalizeEmail, SESSION_TTL_MS } from './crypto';

import { CONSENT_VERSION } from './consent';
export { CONSENT_VERSION } from './consent';
const TTL = 10 * 60_000;
export const EMAIL_PROOF_TTL = 15 * 60_000;
function codeHash(id: string, code: string) {
  const secret = process.env.AUTH_CODE_SECRET;
  if (!secret || secret.length < 32) throw new Error('AUTH_CODE_SECRET_REQUIRED');
  return createHmac('sha256', secret).update(`${id}:${code}`).digest('hex');
}
export async function requestEmailCode(db: PrismaClient, input: { email: string; purpose: EmailCodePurpose; binding: string; oldProof?: string }, send: (email: string, code: string) => Promise<void>) {
  const email = normalizeEmail(input.email);
  codeHash('', ''); // Validate configuration before changing state.
  await throttle(db, 'email-code', email, 3);
  const id = randomUUID(), code = String(randomInt(0, 1_000_000)).padStart(6, '0');
  const expiresAt = new Date(Date.now() + TTL);
  await db.$transaction(async tx => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`otp:${email}`}, 0))`;
    if (await tx.emailCodeChallenge.findFirst({ where: { email, createdAt: { gt: new Date(Date.now() - 60_000) } } })) throw new AuthError('resend_cooldown');
    let context: Prisma.InputJsonValue | undefined;
    if (input.purpose === 'EMAIL_NEW') {
      const grant = await tx.emailProof.findFirst({ where: { tokenHash: hashToken(input.oldProof ?? ''), binding: input.binding, purpose: 'EMAIL_OLD', consumedAt: null, expiresAt: { gt: new Date() } } });
      const user = await tx.user.findUnique({ where: { id: input.binding } });
      if (!grant || !user || grant.email !== user.email || email === user.email) throw new AuthError('reauth_required');
      context = { oldEmail: user.email };
    }
    await tx.emailCodeChallenge.updateMany({ where: { email, purpose: input.purpose, binding: input.binding, consumedAt: null }, data: { consumedAt: new Date() } });
    await tx.emailCodeChallenge.deleteMany({ where: { expiresAt: { lt: new Date(Date.now() - TTL) } } });
    await tx.emailProof.deleteMany({ where: { expiresAt: { lt: new Date() } } });
    await tx.emailCodeChallenge.create({ data: { id, email, purpose: input.purpose, binding: input.binding, codeHash: codeHash(id, code), expiresAt, context } });
  });
  try { await send(email, code); }
  catch { await db.emailCodeChallenge.updateMany({ where: { id }, data: { consumedAt: new Date() } }); throw new Error('MAIL_UNAVAILABLE'); }
  return { challengeId: id, expiresAt, resendAfter: 60 };
}
export async function verifyEmailCode(db: PrismaClient, input: { challengeId: string; code: string; purpose: EmailCodePurpose; binding: string }) {
  const token = newToken();
  const result = await db.$transaction(async tx => {
    const counted = await tx.emailCodeChallenge.updateMany({ where: { id: input.challengeId, purpose: input.purpose, binding: input.binding, consumedAt: null, expiresAt: { gt: new Date() }, attempts: { lt: 5 } }, data: { attempts: { increment: 1 } } });
    if (counted.count !== 1) return null;
    const challenge = await tx.emailCodeChallenge.findUniqueOrThrow({ where: { id: input.challengeId } });
    // Invalid attempts commit; throwing here would roll the counter back.
    if (!/^\d{6}$/.test(input.code) || !timingSafeEqual(Buffer.from(challenge.codeHash, 'hex'), Buffer.from(codeHash(challenge.id, input.code), 'hex'))) return null;
    await tx.emailCodeChallenge.update({ where: { id: challenge.id }, data: { consumedAt: new Date() } });
    await tx.emailProof.create({ data: { tokenHash: hashToken(token), email: challenge.email, binding: challenge.binding, purpose: challenge.purpose, expiresAt: new Date(Date.now() + TTL), context: challenge.context === null ? undefined : challenge.context as Prisma.InputJsonValue } });
    if (input.purpose === 'CHECKOUT') {
      const guest = await tx.guestSession.updateMany({ where: { id: input.binding, expiresAt: { gt: new Date() } }, data: { verifiedEmail: challenge.email, emailVerifiedAt: new Date() } });
      if (guest.count !== 1) throw new AuthError('unauthorized');
    }
    return { email: challenge.email, proof: token };
  });
  if (!result) throw new AuthError('invalid_code');
  return result;
}
export async function finishCodeLogin(db: PrismaClient, proof: string, profile?: { name: string; marketing: boolean }, previousSession?: string) {
  const token = newToken(), expiresAt = new Date(Date.now() + SESSION_TTL_MS);
  const user = await db.$transaction(async tx => {
    const grant = await tx.emailProof.findFirst({ where: { tokenHash: hashToken(proof), purpose: 'LOGIN', binding: 'login', consumedAt: null, expiresAt: { gt: new Date() } } });
    if (!grant) throw new AuthError('invalid_code');
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`registration:${grant.email}`}, 0))`;
    let user = await tx.user.findUnique({ where: { email: grant.email } });
    if (!user && !profile) throw new AuthError('registration_required');
    if (profile && profile.name.trim().length > 100) throw new AuthError('name_required');
    const used = await tx.emailProof.updateMany({ where: { id: grant.id, consumedAt: null }, data: { consumedAt: new Date() } });
    if (used.count !== 1) throw new AuthError('invalid_code');
    if (!user) {
      user = await tx.user.create({ data: { email: grant.email, name: profile!.name.trim() || null, marketingSubscribed: profile!.marketing, marketingConsentAt: new Date(), marketingConsentVersion: CONSENT_VERSION } });
      await tx.consentEvent.create({ data: { userId: user.id, enabled: profile!.marketing, version: CONSENT_VERSION } });
    }
    await tx.order.updateMany({ where: { channel: 'WEBSITE', userId: null, buyerEmail: user.email }, data: { userId: user.id, guestSessionId: null } });
    await tx.session.create({ data: { userId: user.id, tokenHash: hashToken(token), expiresAt, emailVerifiedAt: new Date() } });
    if (previousSession) await tx.session.deleteMany({ where: { tokenHash: hashToken(previousSession) } });
    return { id: user.id, email: user.email, name: user.name, role: user.role };
  });
  return { user, token, expiresAt };
}
export async function updateProfile(db: PrismaClient, userId: string, name: string, marketing: boolean) {
  if (name.trim().length > 100) throw new AuthError('name_required');
  await db.$transaction(async tx => {
    await tx.$queryRaw`SELECT id FROM "User" WHERE id = ${userId}::uuid FOR UPDATE`;
    const user = await tx.user.findUniqueOrThrow({ where: { id: userId } });
    await tx.user.update({ where: { id: userId }, data: { name: name.trim() || null, marketingSubscribed: marketing, ...((user.marketingSubscribed !== marketing || user.marketingConsentVersion !== CONSENT_VERSION) ? { marketingConsentAt: new Date(), marketingConsentVersion: CONSENT_VERSION } : {}) } });
    if (user.marketingSubscribed !== marketing || user.marketingConsentVersion !== CONSENT_VERSION) await tx.consentEvent.create({ data: { userId, enabled: marketing, version: CONSENT_VERSION } });
  });
}
export async function changeEmail(db: PrismaClient, userId: string, proof: string, sessionId: string) {
  await db.$transaction(async tx => {
    await tx.$queryRaw`SELECT id FROM "User" WHERE id = ${userId}::uuid FOR UPDATE`;
    const grant = await tx.emailProof.findFirst({ where: { tokenHash: hashToken(proof), purpose: 'EMAIL_NEW', binding: userId, consumedAt: null, expiresAt: { gt: new Date() } } });
    const user = await tx.user.findUniqueOrThrow({ where: { id: userId } });
    if (!grant || (grant.context as { oldEmail?: string } | null)?.oldEmail !== user.email) throw new AuthError('reauth_required');
    const currentSession = await tx.session.findFirst({ where: { id: sessionId, userId, expiresAt: { gt: new Date() } } });
    if (!currentSession) throw new AuthError('unauthorized');
    if (await tx.user.findUnique({ where: { email: grant.email } })) throw new AuthError('email_in_use');
    await tx.emailProof.update({ where: { id: grant.id }, data: { consumedAt: new Date() } });
    await tx.user.update({ where: { id: userId }, data: { email: grant.email } });
    await tx.session.deleteMany({ where: { userId, id: { not: sessionId } } });
    await tx.session.update({ where: { id: sessionId }, data: { emailVerifiedAt: new Date() } });
    await tx.loginChallenge.deleteMany({ where: { email: user.email } });
    await tx.emailProof.updateMany({ where: { binding: userId, consumedAt: null }, data: { consumedAt: new Date() } });
    await tx.emailCodeChallenge.updateMany({ where: { binding: userId, consumedAt: null }, data: { consumedAt: new Date() } });
    await tx.auditLog.create({ data: { actorId: userId, action: 'email.updated', entityType: 'User', entityId: userId } });
  });
}
