-- CreateEnum
CREATE TYPE "RefundStatus" AS ENUM ('PENDING', 'PROCESSING', 'UNKNOWN', 'SUCCEEDED', 'CANCELED', 'NEEDS_REVIEW');

-- CreateEnum
CREATE TYPE "RefundItemStatus" AS ENUM ('RESERVED', 'REFUNDED', 'RELEASED');

-- AlterTable
ALTER TABLE "Payment" ADD COLUMN     "intentSnapshot" JSONB,
ADD COLUMN     "refundedMinor" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "requestFormat" VARCHAR(64);

-- CreateTable
CREATE TABLE "Refund" (
    "id" UUID NOT NULL,
    "orderId" UUID NOT NULL,
    "paymentId" UUID NOT NULL,
    "actorId" UUID NOT NULL,
    "requestKey" UUID NOT NULL,
    "fingerprint" CHAR(64) NOT NULL,
    "idempotencyKey" UUID NOT NULL,
    "provider" VARCHAR(32) NOT NULL,
    "providerAccountId" VARCHAR(128) NOT NULL,
    "providerRefundId" VARCHAR(128),
    "status" "RefundStatus" NOT NULL DEFAULT 'PENDING',
    "amountMinor" INTEGER NOT NULL,
    "currency" CHAR(3) NOT NULL,
    "testMode" BOOLEAN NOT NULL,
    "reason" VARCHAR(500) NOT NULL,
    "requestBody" JSONB NOT NULL,
    "requestFormat" VARCHAR(64) NOT NULL,
    "createStartedAt" TIMESTAMPTZ(3),
    "verifiedAt" TIMESTAMPTZ(3),
    "lastErrorCode" VARCHAR(64),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "Refund_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RefundItem" (
    "id" UUID NOT NULL,
    "refundId" UUID NOT NULL,
    "orderItemId" UUID NOT NULL,
    "status" "RefundItemStatus" NOT NULL DEFAULT 'RESERVED',
    "cashMinor" INTEGER NOT NULL,
    "restorePoints" INTEGER NOT NULL,
    "cancelPoints" INTEGER NOT NULL,

    CONSTRAINT "RefundItem_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "Refund_requestKey_key" ON "Refund"("requestKey");

-- CreateIndex
CREATE UNIQUE INDEX "Refund_idempotencyKey_key" ON "Refund"("idempotencyKey");

-- CreateIndex
CREATE INDEX "Refund_orderId_createdAt_idx" ON "Refund"("orderId", "createdAt");

-- CreateIndex
CREATE INDEX "Refund_status_createdAt_idx" ON "Refund"("status", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "Refund_provider_providerAccountId_providerRefundId_key" ON "Refund"("provider", "providerAccountId", "providerRefundId");

-- CreateIndex
CREATE INDEX "RefundItem_orderItemId_status_idx" ON "RefundItem"("orderItemId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "RefundItem_refundId_orderItemId_key" ON "RefundItem"("refundId", "orderItemId");

-- AddForeignKey
ALTER TABLE "Refund" ADD CONSTRAINT "Refund_actorId_fkey" FOREIGN KEY ("actorId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Refund" ADD CONSTRAINT "Refund_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "Order"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Refund" ADD CONSTRAINT "Refund_paymentId_fkey" FOREIGN KEY ("paymentId") REFERENCES "Payment"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RefundItem" ADD CONSTRAINT "RefundItem_refundId_fkey" FOREIGN KEY ("refundId") REFERENCES "Refund"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RefundItem" ADD CONSTRAINT "RefundItem_orderItemId_fkey" FOREIGN KEY ("orderItemId") REFERENCES "OrderItem"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


UPDATE "Payment" SET "refundedMinor" = "amountMinor" WHERE status = 'REFUNDED';
ALTER TABLE "Payment" ADD CONSTRAINT "Payment_refunded_minor_check" CHECK ("refundedMinor" >= 0 AND "refundedMinor" <= "amountMinor");
ALTER TABLE "Refund" ADD CONSTRAINT "Refund_amount_check" CHECK ("amountMinor" > 0);
ALTER TABLE "RefundItem" ADD CONSTRAINT "RefundItem_amount_check" CHECK ("cashMinor" >= 0 AND "restorePoints" >= 0 AND "cancelPoints" >= 0);
CREATE UNIQUE INDEX "RefundItem_one_active_per_unit" ON "RefundItem" ("orderItemId") WHERE status <> 'RELEASED';
