-- CreateTable
CREATE TABLE "SupportThread" (
    "id" UUID NOT NULL,
    "userId" UUID,
    "guestSessionId" UUID,
    "orderId" UUID,
    "orderItemId" UUID,
    "category" VARCHAR(24) NOT NULL,
    "status" VARCHAR(24) NOT NULL DEFAULT 'SELF_SERVICE',
    "revision" INTEGER NOT NULL DEFAULT 1,
    "lastSeq" INTEGER NOT NULL DEFAULT 0,
    "buyerReadSeq" INTEGER NOT NULL DEFAULT 0,
    "agentReadSeq" INTEGER NOT NULL DEFAULT 0,
    "agentId" UUID,
    "helpful" BOOLEAN NOT NULL DEFAULT false,
    "actionPending" BOOLEAN NOT NULL DEFAULT false,
    "retention" VARCHAR(16) NOT NULL DEFAULT 'NORMAL',
    "retentionReason" VARCHAR(1000),
    "retentionReviewAt" TIMESTAMPTZ(3),
    "waitingSince" TIMESTAMPTZ(3),
    "closedAt" TIMESTAMPTZ(3),
    "closedBy" VARCHAR(12),
    "purgeQueuedAt" TIMESTAMPTZ(3),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "SupportThread_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SupportMessage" (
    "id" UUID NOT NULL,
    "threadId" UUID NOT NULL,
    "seq" INTEGER NOT NULL,
    "sender" VARCHAR(16) NOT NULL,
    "internal" BOOLEAN NOT NULL DEFAULT false,
    "body" VARCHAR(8000) NOT NULL,
    "safeBody" VARCHAR(8000),
    "needsReview" BOOLEAN NOT NULL DEFAULT false,
    "link" VARCHAR(200),
    "visibleAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SupportMessage_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SupportAction" (
    "id" UUID NOT NULL,
    "threadId" UUID NOT NULL,
    "actorId" UUID,
    "action" VARCHAR(32) NOT NULL,
    "revision" INTEGER NOT NULL,
    "requestKey" UUID NOT NULL,
    "fingerprint" CHAR(64) NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SupportAction_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SupportSettings" (
    "id" VARCHAR(16) NOT NULL DEFAULT 'main',
    "revision" INTEGER NOT NULL DEFAULT 1,
    "weekdays" INTEGER[] DEFAULT ARRAY[]::INTEGER[],
    "exceptions" JSONB NOT NULL DEFAULT '[]',
    "waitingDays" INTEGER NOT NULL DEFAULT 7,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "SupportSettings_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SupportPurge" (
    "requestKeys" UUID[],
    "id" UUID NOT NULL,
    "closedAt" TIMESTAMPTZ(3) NOT NULL,
    "purgedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "messageCount" INTEGER NOT NULL,
    "helpful" BOOLEAN NOT NULL,

    CONSTRAINT "SupportPurge_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "SupportThread_userId_updatedAt_idx" ON "SupportThread"("userId", "updatedAt");

-- CreateIndex
CREATE INDEX "SupportThread_guestSessionId_updatedAt_idx" ON "SupportThread"("guestSessionId", "updatedAt");

-- CreateIndex
CREATE INDEX "SupportThread_status_updatedAt_idx" ON "SupportThread"("status", "updatedAt");

-- CreateIndex
CREATE INDEX "SupportThread_orderId_idx" ON "SupportThread"("orderId");

-- CreateIndex
CREATE UNIQUE INDEX "SupportMessage_threadId_seq_key" ON "SupportMessage"("threadId", "seq");

-- CreateIndex
CREATE UNIQUE INDEX "SupportAction_requestKey_key" ON "SupportAction"("requestKey");

-- CreateIndex
CREATE UNIQUE INDEX "SupportAction_threadId_revision_key" ON "SupportAction"("threadId", "revision");

-- AddForeignKey
ALTER TABLE "SupportThread" ADD CONSTRAINT "SupportThread_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SupportThread" ADD CONSTRAINT "SupportThread_guestSessionId_fkey" FOREIGN KEY ("guestSessionId") REFERENCES "GuestSession"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SupportThread" ADD CONSTRAINT "SupportThread_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "Order"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SupportThread" ADD CONSTRAINT "SupportThread_agentId_fkey" FOREIGN KEY ("agentId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SupportMessage" ADD CONSTRAINT "SupportMessage_threadId_fkey" FOREIGN KEY ("threadId") REFERENCES "SupportThread"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SupportAction" ADD CONSTRAINT "SupportAction_threadId_fkey" FOREIGN KEY ("threadId") REFERENCES "SupportThread"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SupportAction" ADD CONSTRAINT "SupportAction_actorId_fkey" FOREIGN KEY ("actorId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


ALTER TABLE "SupportThread" ADD CONSTRAINT "SupportThread_state_check" CHECK (
  ("userId" IS NOT NULL OR "guestSessionId" IS NOT NULL) AND
  category IN ('ABOUT','PAYMENT','INSTALLATION','USAGE','TROUBLE','REFUND') AND
  status IN ('SELF_SERVICE','QUEUED','IN_PROGRESS','WAITING_CUSTOMER','CLOSED') AND
  retention IN ('NORMAL','REVIEW','HELD') AND revision>0 AND "lastSeq">=0 AND
  "buyerReadSeq">=0 AND "agentReadSeq">=0 AND "buyerReadSeq"<="lastSeq" AND "agentReadSeq"<="lastSeq" AND
  ((status='CLOSED' AND "closedAt" IS NOT NULL AND "closedBy" IN ('BUYER','STAFF')) OR (status<>'CLOSED' AND "closedAt" IS NULL AND "closedBy" IS NULL)) AND
  (retention<>'HELD' OR ("retentionReason" IS NOT NULL AND "retentionReviewAt" IS NOT NULL)) AND
  ("orderItemId" IS NULL OR "orderId" IS NOT NULL)
);
ALTER TABLE "SupportMessage" ADD CONSTRAINT "SupportMessage_state_check" CHECK (seq>0 AND sender IN ('BUYER','AGENT','SYSTEM','FAQ') AND length(body)>0 AND (NOT "needsReview" OR "safeBody" IS NULL));
ALTER TABLE "SupportSettings" ADD CONSTRAINT "SupportSettings_state_check" CHECK (id='main' AND revision>0 AND "waitingDays" BETWEEN 1 AND 90 AND weekdays <@ ARRAY[0,1,2,3,4,5,6]);
CREATE FUNCTION check_support_thread_links() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF NEW."orderItemId" IS NOT NULL AND NOT EXISTS (SELECT 1 FROM "OrderItem" WHERE id=NEW."orderItemId" AND "orderId"=NEW."orderId") THEN RAISE EXCEPTION 'Invalid support order position'; END IF;
 IF TG_OP='UPDATE' AND (NEW."orderId" IS DISTINCT FROM OLD."orderId" OR NEW."orderItemId" IS DISTINCT FROM OLD."orderItemId" OR NEW.category<>OLD.category OR NEW.revision<OLD.revision OR NEW."lastSeq"<OLD."lastSeq" OR (OLD."purgeQueuedAt" IS NOT NULL AND NEW."purgeQueuedAt" IS NULL)) THEN RAISE EXCEPTION 'Support context is immutable'; END IF;
 RETURN NEW;
END; $$;
CREATE TRIGGER support_thread_links BEFORE INSERT OR UPDATE ON "SupportThread" FOR EACH ROW EXECUTE FUNCTION check_support_thread_links();
CREATE FUNCTION protect_support_message() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF NEW.body<>OLD.body OR NEW.sender<>OLD.sender OR NEW."threadId"<>OLD."threadId" OR NEW.seq<>OLD.seq OR NEW.internal<>OLD.internal OR NEW.link IS DISTINCT FROM OLD.link OR NEW."visibleAt"<>OLD."visibleAt" THEN RAISE EXCEPTION 'Support original is immutable'; END IF;
 RETURN NEW;
END; $$;
CREATE TRIGGER support_message_original BEFORE UPDATE ON "SupportMessage" FOR EACH ROW EXECUTE FUNCTION protect_support_message();
CREATE FUNCTION protect_support_action() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'Support action is immutable'; END; $$;
CREATE TRIGGER support_action_immutable BEFORE UPDATE ON "SupportAction" FOR EACH ROW EXECUTE FUNCTION protect_support_action();
CREATE TRIGGER support_purge_immutable BEFORE UPDATE OR DELETE ON "SupportPurge" FOR EACH ROW EXECUTE FUNCTION protect_support_action();
