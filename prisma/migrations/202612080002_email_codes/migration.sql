CREATE TYPE "EmailCodePurpose" AS ENUM ('LOGIN', 'CHECKOUT', 'EMAIL_OLD', 'EMAIL_NEW');
ALTER TABLE "User" ADD COLUMN "name" VARCHAR(100), ADD COLUMN "marketingSubscribed" BOOLEAN NOT NULL DEFAULT false, ADD COLUMN "marketingConsentAt" TIMESTAMPTZ(3), ADD COLUMN "marketingConsentVersion" VARCHAR(64);
ALTER TABLE "GuestSession" ADD COLUMN "verifiedEmail" VARCHAR(254), ADD COLUMN "emailVerifiedAt" TIMESTAMPTZ(3);
CREATE TABLE "EmailCodeChallenge" (
  "id" UUID PRIMARY KEY, "email" VARCHAR(254) NOT NULL, "purpose" "EmailCodePurpose" NOT NULL,
  "binding" VARCHAR(128) NOT NULL, "codeHash" CHAR(64) NOT NULL, "attempts" INTEGER NOT NULL DEFAULT 0,
  "expiresAt" TIMESTAMPTZ(3) NOT NULL, "consumedAt" TIMESTAMPTZ(3), "context" JSONB,
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "EmailCodeChallenge_attempts_valid" CHECK ("attempts" BETWEEN 0 AND 5)
);
CREATE INDEX "EmailCodeChallenge_email_createdAt_idx" ON "EmailCodeChallenge" ("email", "createdAt");
CREATE INDEX "EmailCodeChallenge_expiresAt_idx" ON "EmailCodeChallenge" ("expiresAt");
CREATE TABLE "EmailProof" (
  "id" UUID PRIMARY KEY, "tokenHash" CHAR(64) NOT NULL UNIQUE, "email" VARCHAR(254) NOT NULL,
  "purpose" "EmailCodePurpose" NOT NULL, "binding" VARCHAR(128) NOT NULL, "context" JSONB,
  "expiresAt" TIMESTAMPTZ(3) NOT NULL, "consumedAt" TIMESTAMPTZ(3), "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX "EmailProof_expiresAt_idx" ON "EmailProof" ("expiresAt");
CREATE TABLE "ConsentEvent" (
  "id" UUID PRIMARY KEY, "userId" UUID NOT NULL REFERENCES "User"("id") ON DELETE CASCADE,
  "enabled" BOOLEAN NOT NULL, "version" VARCHAR(64) NOT NULL, "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX "ConsentEvent_userId_createdAt_idx" ON "ConsentEvent" ("userId", "createdAt");

ALTER TABLE "Order" ADD COLUMN "buyerEmailVerifiedAt" TIMESTAMPTZ(3);
