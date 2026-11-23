CREATE TABLE "GuestSession" (
  "id" UUID NOT NULL,
  "tokenHash" CHAR(64) NOT NULL,
  "expiresAt" TIMESTAMPTZ(3) NOT NULL,
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "GuestSession_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "GuestSession_tokenHash_key" ON "GuestSession"("tokenHash");
CREATE INDEX "GuestSession_expiresAt_idx" ON "GuestSession"("expiresAt");
ALTER TABLE "Order"
  ADD COLUMN "buyerEmail" VARCHAR(320),
  ADD COLUMN "guestSessionId" UUID,
  ADD COLUMN "checkoutKey" UUID,
  ADD COLUMN "checkoutFingerprint" CHAR(64);
ALTER TABLE "Order" ADD CONSTRAINT "Order_guestSessionId_fkey" FOREIGN KEY ("guestSessionId") REFERENCES "GuestSession"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
CREATE UNIQUE INDEX "Order_checkoutKey_key" ON "Order"("checkoutKey");
CREATE INDEX "Order_guestSessionId_idx" ON "Order"("guestSessionId");
CREATE INDEX "Order_buyerEmail_userId_idx" ON "Order"("buyerEmail", "userId");
ALTER TABLE "Order" DROP CONSTRAINT "Order_source_valid";
ALTER TABLE "Order" ADD CONSTRAINT "Order_source_valid" CHECK (
  ("channel" = 'WEBSITE' AND ("userId" IS NOT NULL OR ("guestSessionId" IS NOT NULL AND "buyerEmail" IS NOT NULL)) AND "externalOrderId" IS NULL AND "channelAccountId" = 'website') OR
  ("channel" <> 'WEBSITE' AND "externalOrderId" IS NOT NULL)
);
ALTER TABLE "Payment"
  ADD COLUMN "testMode" BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN "requestBody" JSONB,
  ADD COLUMN "createStartedAt" TIMESTAMPTZ(3),
  ADD COLUMN "confirmationUrl" TEXT;
