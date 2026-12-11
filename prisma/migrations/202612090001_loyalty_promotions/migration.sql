-- CreateEnum
CREATE TYPE "CouponType" AS ENUM ('FIXED', 'PERCENT');

-- CreateEnum
CREATE TYPE "CouponUseStatus" AS ENUM ('RESERVED', 'CONSUMED', 'RELEASED');

-- AlterTable
ALTER TABLE "Order" ADD COLUMN     "expiresAt" TIMESTAMPTZ(3) NOT NULL DEFAULT (now() + interval '30 minutes'),
ADD COLUMN     "pricingSnapshot" JSONB;

-- AlterTable
ALTER TABLE "OrderItem" ADD COLUMN     "bonusEarnedPoints" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "bonusSpentPoints" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "cashPaidMinor" INTEGER,
ADD COLUMN     "couponDiscountMinor" INTEGER NOT NULL DEFAULT 0;

-- CreateTable
CREATE TABLE "BonusLot" (
    "id" UUID NOT NULL,
    "orderItemId" UUID NOT NULL,
    "amount" INTEGER NOT NULL,
    "remaining" INTEGER NOT NULL,
    "availableAt" TIMESTAMPTZ(3) NOT NULL,
    "expiresAt" TIMESTAMPTZ(3) NOT NULL,
    "frozenAt" TIMESTAMPTZ(3),
    "canceledAt" TIMESTAMPTZ(3),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "BonusLot_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "BonusUse" (
    "id" UUID NOT NULL,
    "lotId" UUID NOT NULL,
    "orderItemId" UUID NOT NULL,
    "amount" INTEGER NOT NULL,
    "restored" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "BonusUse_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "BonusDebt" (
    "id" UUID NOT NULL,
    "lotId" UUID NOT NULL,
    "owed" INTEGER NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "BonusDebt_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "BonusDebtSettlement" (
    "id" UUID NOT NULL,
    "debtId" UUID NOT NULL,
    "lotId" UUID NOT NULL,
    "amount" INTEGER NOT NULL,
    "restored" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "BonusDebtSettlement_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "BonusEntry" (
    "id" UUID NOT NULL,
    "eventKey" VARCHAR(240) NOT NULL,
    "lotId" UUID NOT NULL,
    "kind" VARCHAR(32) NOT NULL,
    "points" INTEGER NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "BonusEntry_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Coupon" (
    "id" UUID NOT NULL,
    "code" VARCHAR(64) NOT NULL,
    "type" "CouponType" NOT NULL,
    "value" INTEGER NOT NULL,
    "enabled" BOOLEAN NOT NULL DEFAULT false,
    "startsAt" TIMESTAMPTZ(3) NOT NULL,
    "endsAt" TIMESTAMPTZ(3) NOT NULL,
    "firstPurchase" BOOLEAN NOT NULL DEFAULT false,
    "maxUses" INTEGER,
    "perBuyerLimit" INTEGER NOT NULL DEFAULT 1,
    "minSubtotalMinor" INTEGER NOT NULL DEFAULT 0,
    "planIds" UUID[],
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Coupon_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CouponUse" (
    "id" UUID NOT NULL,
    "couponId" UUID NOT NULL,
    "orderId" UUID NOT NULL,
    "buyerHash" CHAR(64) NOT NULL,
    "status" "CouponUseStatus" NOT NULL DEFAULT 'RESERVED',
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CouponUse_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "BonusLot_orderItemId_key" ON "BonusLot"("orderItemId");

-- CreateIndex
CREATE INDEX "BonusLot_availableAt_expiresAt_idx" ON "BonusLot"("availableAt", "expiresAt");

-- CreateIndex
CREATE INDEX "BonusUse_orderItemId_idx" ON "BonusUse"("orderItemId");

-- CreateIndex
CREATE UNIQUE INDEX "BonusUse_lotId_orderItemId_key" ON "BonusUse"("lotId", "orderItemId");

-- CreateIndex
CREATE UNIQUE INDEX "BonusDebt_lotId_key" ON "BonusDebt"("lotId");

-- CreateIndex
CREATE INDEX "BonusDebtSettlement_debtId_createdAt_idx" ON "BonusDebtSettlement"("debtId", "createdAt");

-- CreateIndex
CREATE INDEX "BonusDebtSettlement_lotId_idx" ON "BonusDebtSettlement"("lotId");

-- CreateIndex
CREATE UNIQUE INDEX "BonusEntry_eventKey_key" ON "BonusEntry"("eventKey");

-- CreateIndex
CREATE INDEX "BonusEntry_lotId_createdAt_idx" ON "BonusEntry"("lotId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "Coupon_code_key" ON "Coupon"("code");

-- CreateIndex
CREATE UNIQUE INDEX "CouponUse_orderId_key" ON "CouponUse"("orderId");

-- CreateIndex
CREATE INDEX "CouponUse_couponId_buyerHash_status_idx" ON "CouponUse"("couponId", "buyerHash", "status");

-- CreateIndex
CREATE INDEX "CouponUse_buyerHash_status_idx" ON "CouponUse"("buyerHash", "status");

-- AddForeignKey
ALTER TABLE "BonusLot" ADD CONSTRAINT "BonusLot_orderItemId_fkey" FOREIGN KEY ("orderItemId") REFERENCES "OrderItem"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BonusUse" ADD CONSTRAINT "BonusUse_lotId_fkey" FOREIGN KEY ("lotId") REFERENCES "BonusLot"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BonusUse" ADD CONSTRAINT "BonusUse_orderItemId_fkey" FOREIGN KEY ("orderItemId") REFERENCES "OrderItem"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BonusDebt" ADD CONSTRAINT "BonusDebt_lotId_fkey" FOREIGN KEY ("lotId") REFERENCES "BonusLot"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BonusDebtSettlement" ADD CONSTRAINT "BonusDebtSettlement_debtId_fkey" FOREIGN KEY ("debtId") REFERENCES "BonusDebt"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BonusDebtSettlement" ADD CONSTRAINT "BonusDebtSettlement_lotId_fkey" FOREIGN KEY ("lotId") REFERENCES "BonusLot"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BonusEntry" ADD CONSTRAINT "BonusEntry_lotId_fkey" FOREIGN KEY ("lotId") REFERENCES "BonusLot"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CouponUse" ADD CONSTRAINT "CouponUse_couponId_fkey" FOREIGN KEY ("couponId") REFERENCES "Coupon"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CouponUse" ADD CONSTRAINT "CouponUse_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "Order"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- Unknown historical allocations stay nullable; new checkout snapshots always freeze exact shares.
ALTER TABLE "OrderItem" ADD CONSTRAINT "OrderItem_promotion_shares_check" CHECK (
  "couponDiscountMinor" >= 0 AND "bonusSpentPoints" >= 0 AND "bonusEarnedPoints" >= 0 AND
  ("cashPaidMinor" IS NULL OR ("cashPaidMinor" >= 0 AND "cashPaidMinor"::bigint + "couponDiscountMinor" + "bonusSpentPoints"::bigint * 100 = "unitPriceMinor"))
);
ALTER TABLE "BonusLot" ADD CONSTRAINT "BonusLot_amount_check" CHECK (amount >= 0 AND remaining >= 0 AND remaining <= amount AND "expiresAt" > "availableAt");
ALTER TABLE "BonusUse" ADD CONSTRAINT "BonusUse_amount_check" CHECK (amount > 0 AND restored >= 0 AND restored <= amount);
ALTER TABLE "BonusDebt" ADD CONSTRAINT "BonusDebt_amount_check" CHECK (owed >= 0);
ALTER TABLE "BonusDebtSettlement" ADD CONSTRAINT "BonusDebtSettlement_amount_check" CHECK (amount > 0 AND restored >= 0 AND restored <= amount);
ALTER TABLE "Coupon" ADD CONSTRAINT "Coupon_conditions_check" CHECK (value > 0 AND (type <> 'PERCENT' OR value <= 100) AND "endsAt" > "startsAt" AND "perBuyerLimit" > 0 AND "minSubtotalMinor" >= 0 AND ("maxUses" IS NULL OR "maxUses" > 0));
ALTER TABLE "OrderItem" ADD CONSTRAINT "OrderItem_legacy_promotion_check" CHECK ("cashPaidMinor" IS NOT NULL OR ("couponDiscountMinor" = 0 AND "bonusSpentPoints" = 0 AND "bonusEarnedPoints" = 0));
CREATE FUNCTION protect_bonus_entry() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'Bonus journal is append-only';
END;
$$;
CREATE TRIGGER bonus_entry_append_only BEFORE UPDATE OR DELETE ON "BonusEntry" FOR EACH ROW EXECUTE FUNCTION protect_bonus_entry();
