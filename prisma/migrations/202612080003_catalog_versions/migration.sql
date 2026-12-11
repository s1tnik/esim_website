ALTER TABLE "Plan" ADD COLUMN "letoCode" VARCHAR(64);
CREATE UNIQUE INDEX "Plan_letoCode_key" ON "Plan"("letoCode");
CREATE TYPE "CatalogVersionStatus" AS ENUM ('STAGED', 'PUBLISHED', 'ROLLED_BACK');
CREATE TABLE "CatalogVersion" (
  "id" UUID PRIMARY KEY, "status" "CatalogVersionStatus" NOT NULL DEFAULT 'STAGED',
  "actorId" UUID NOT NULL, "filename" VARCHAR(200) NOT NULL, "checksum" CHAR(64) NOT NULL,
  "baseVersionId" UUID, "rows" JSONB NOT NULL, "undo" JSONB,
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP, "publishedAt" TIMESTAMPTZ(3)
);
CREATE INDEX "CatalogVersion_status_publishedAt_idx" ON "CatalogVersion" ("status", "publishedAt");

-- Unknown supplier prices must not be recorded as zero-cost purchases.
ALTER TABLE "Plan" ALTER COLUMN "costAmount" DROP NOT NULL, ALTER COLUMN "costCurrency" DROP NOT NULL;
