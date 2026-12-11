ALTER TABLE "Plan" ADD COLUMN "supplierName" VARCHAR(500), ADD COLUMN "supplierSnapshot" JSONB,
 ADD COLUMN "costRevision" INTEGER NOT NULL DEFAULT 0, ADD COLUMN "costReviewedRevision" INTEGER NOT NULL DEFAULT 0;
UPDATE "Plan" SET "costRevision"=1, "costReviewedRevision"=1 WHERE "costAmount" IS NOT NULL AND "costCurrency" IS NOT NULL;
ALTER TABLE "Plan" ADD CONSTRAINT "Plan_cost_review_valid" CHECK ("costRevision">=0 AND "costReviewedRevision">=0 AND "costReviewedRevision"<="costRevision");
CREATE TABLE "SupplierCatalogSync" (
 id UUID PRIMARY KEY, "actorId" UUID NOT NULL REFERENCES "User"(id) ON DELETE RESTRICT ON UPDATE CASCADE,
 "requestKey" UUID NOT NULL UNIQUE, "sourceAccountId" VARCHAR(128) NOT NULL,
 status VARCHAR(16) NOT NULL DEFAULT 'QUEUED' CHECK (status IN ('QUEUED','RUNNING','SUCCEEDED','FAILED')),
 total INTEGER, received INTEGER NOT NULL DEFAULT 0 CHECK(received>=0), pages INTEGER NOT NULL DEFAULT 0 CHECK(pages>=0),
 attempts INTEGER NOT NULL DEFAULT 0 CHECK(attempts>=0), "leaseToken" UUID, "lockedUntil" TIMESTAMPTZ(3), "failureCode" VARCHAR(64),
 "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP, "finishedAt" TIMESTAMPTZ(3)
);
CREATE INDEX "SupplierCatalogSync_status_createdAt_idx" ON "SupplierCatalogSync"(status,"createdAt");
CREATE UNIQUE INDEX "SupplierCatalogSync_one_active" ON "SupplierCatalogSync"((1)) WHERE status IN ('QUEUED','RUNNING');
CREATE TABLE "SupplierCostChange" (
 id UUID PRIMARY KEY, "planId" UUID NOT NULL REFERENCES "Plan"(id) ON DELETE RESTRICT ON UPDATE CASCADE,
 "syncId" UUID REFERENCES "SupplierCatalogSync"(id) ON DELETE RESTRICT ON UPDATE CASCADE,
 revision INTEGER NOT NULL CHECK(revision>0), "previousAmount" DECIMAL(18,6), "previousCurrency" CHAR(3),
 amount DECIMAL(18,6) NOT NULL CHECK(amount>=0), currency CHAR(3) NOT NULL CHECK(currency ~ '^[A-Z]{3}$'),
 "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP, UNIQUE("planId",revision)
);
CREATE TABLE "SupplierCostReview" (
 id UUID PRIMARY KEY, "planId" UUID NOT NULL REFERENCES "Plan"(id) ON DELETE RESTRICT ON UPDATE CASCADE,
 "actorId" UUID NOT NULL REFERENCES "User"(id) ON DELETE RESTRICT ON UPDATE CASCADE,
 revision INTEGER NOT NULL CHECK(revision>0), "requestKey" UUID NOT NULL UNIQUE,
 "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP, UNIQUE("planId",revision)
);
CREATE FUNCTION protect_supplier_cost_history() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'Supplier cost history is immutable'; END; $$;
CREATE TRIGGER supplier_cost_change_immutable BEFORE UPDATE OR DELETE ON "SupplierCostChange" FOR EACH ROW EXECUTE FUNCTION protect_supplier_cost_history();
CREATE TRIGGER supplier_cost_review_immutable BEFORE UPDATE OR DELETE ON "SupplierCostReview" FOR EACH ROW EXECUTE FUNCTION protect_supplier_cost_history();
