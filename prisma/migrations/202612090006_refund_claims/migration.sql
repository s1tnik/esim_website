-- AlterTable
ALTER TABLE "Order" ADD COLUMN     "refundTimeZone" VARCHAR(64);

-- CreateTable
CREATE TABLE "RefundClaim" (
    "id" UUID NOT NULL,
    "orderId" UUID NOT NULL,
    "orderItemId" UUID NOT NULL,
    "status" VARCHAR(24) NOT NULL DEFAULT 'OPEN',
    "category" VARCHAR(24) NOT NULL,
    "reason" VARCHAR(2000) NOT NULL,
    "source" VARCHAR(16) NOT NULL,
    "createdById" UUID,
    "firstContactAt" TIMESTAMPTZ(3) NOT NULL,
    "submitBefore" TIMESTAMPTZ(3) NOT NULL,
    "reviewBefore" TIMESTAMPTZ(3) NOT NULL,
    "timeZone" VARCHAR(64) NOT NULL,
    "cashMinor" INTEGER NOT NULL,
    "currency" CHAR(3) NOT NULL,
    "revision" INTEGER NOT NULL DEFAULT 1,
    "publicDecision" VARCHAR(2000),
    "decidedAt" TIMESTAMPTZ(3),
    "completedAt" TIMESTAMPTZ(3),
    "refundId" UUID,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "RefundClaim_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RefundClaimEvent" (
    "id" UUID NOT NULL,
    "claimId" UUID NOT NULL,
    "revision" INTEGER NOT NULL,
    "type" VARCHAR(32) NOT NULL,
    "actorId" UUID,
    "actorRole" "Role",
    "note" VARCHAR(2000),
    "publicMessage" VARCHAR(2000),
    "refundId" UUID,
    "requestKey" UUID,
    "fingerprint" CHAR(64),
    "eventKey" VARCHAR(160) NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "RefundClaimEvent_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "RefundClaim_orderItemId_key" ON "RefundClaim"("orderItemId");

-- CreateIndex
CREATE INDEX "RefundClaim_status_firstContactAt_idx" ON "RefundClaim"("status", "firstContactAt");

-- CreateIndex
CREATE INDEX "RefundClaim_refundId_idx" ON "RefundClaim"("refundId");

-- CreateIndex
CREATE UNIQUE INDEX "RefundClaimEvent_requestKey_key" ON "RefundClaimEvent"("requestKey");

-- CreateIndex
CREATE UNIQUE INDEX "RefundClaimEvent_eventKey_key" ON "RefundClaimEvent"("eventKey");

-- CreateIndex
CREATE UNIQUE INDEX "RefundClaimEvent_claimId_revision_key" ON "RefundClaimEvent"("claimId", "revision");

-- AddForeignKey
ALTER TABLE "RefundClaim" ADD CONSTRAINT "RefundClaim_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "Order"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RefundClaim" ADD CONSTRAINT "RefundClaim_orderItemId_fkey" FOREIGN KEY ("orderItemId") REFERENCES "OrderItem"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RefundClaim" ADD CONSTRAINT "RefundClaim_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RefundClaim" ADD CONSTRAINT "RefundClaim_refundId_fkey" FOREIGN KEY ("refundId") REFERENCES "Refund"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RefundClaimEvent" ADD CONSTRAINT "RefundClaimEvent_claimId_fkey" FOREIGN KEY ("claimId") REFERENCES "RefundClaim"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RefundClaimEvent" ADD CONSTRAINT "RefundClaimEvent_actorId_fkey" FOREIGN KEY ("actorId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RefundClaimEvent" ADD CONSTRAINT "RefundClaimEvent_refundId_fkey" FOREIGN KEY ("refundId") REFERENCES "Refund"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "RefundClaim" ADD CONSTRAINT "RefundClaim_values_check" CHECK (
  status IN ('OPEN','IN_REVIEW','APPROVED','REJECTED','COMPLETED') AND source IN ('BUYER','STAFF')
  AND category IN ('TECHNICAL','NOT_NEEDED','WRONG_PLAN','OTHER') AND "cashMinor" >= 0 AND revision > 0
  AND "firstContactAt" < "submitBefore" AND "reviewBefore" > "firstContactAt"
);
CREATE FUNCTION prevent_refund_claim_event_mutation() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN RAISE EXCEPTION 'Refund claim events are immutable'; END;
$$;
CREATE TRIGGER refund_claim_event_immutable BEFORE UPDATE OR DELETE ON "RefundClaimEvent" FOR EACH ROW EXECUTE FUNCTION prevent_refund_claim_event_mutation();
CREATE FUNCTION check_refund_claim_links() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM "OrderItem" WHERE id = NEW."orderItemId" AND "orderId" = NEW."orderId") THEN RAISE EXCEPTION 'Wrong claim position'; END IF;
  IF NEW."refundId" IS NOT NULL AND NOT EXISTS (SELECT 1 FROM "Refund" WHERE id = NEW."refundId" AND "orderId" = NEW."orderId") THEN RAISE EXCEPTION 'Wrong claim refund'; END IF;
  IF TG_OP = 'UPDATE' AND (NEW."orderId" <> OLD."orderId" OR NEW."orderItemId" <> OLD."orderItemId" OR NEW."firstContactAt" <> OLD."firstContactAt" OR NEW."submitBefore" <> OLD."submitBefore" OR NEW."reviewBefore" <> OLD."reviewBefore" OR NEW."timeZone" <> OLD."timeZone" OR NEW."cashMinor" <> OLD."cashMinor" OR NEW.currency <> OLD.currency OR NEW.revision < OLD.revision) THEN RAISE EXCEPTION 'Claim terms are immutable'; END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER refund_claim_links BEFORE INSERT OR UPDATE ON "RefundClaim" FOR EACH ROW EXECUTE FUNCTION check_refund_claim_links();
