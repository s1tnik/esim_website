ALTER TABLE "OrderItem" ADD COLUMN "supplier" VARCHAR(32) NOT NULL DEFAULT 'tsim', ADD COLUMN "refundedAt" TIMESTAMPTZ(3);
-- Backfill only the provider identity, never rewrite historical SKU or purchased conditions.
UPDATE "OrderItem" i SET "supplier" = p."supplier" FROM "Plan" p WHERE i."planId" = p.id;
