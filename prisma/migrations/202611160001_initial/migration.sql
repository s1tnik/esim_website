-- CreateSchema
CREATE SCHEMA IF NOT EXISTS "public";

-- CreateEnum
CREATE TYPE "Role" AS ENUM ('BUYER', 'SUPPORT', 'ADMIN');

-- CreateEnum
CREATE TYPE "Channel" AS ENUM ('WEBSITE', 'YANDEX_MARKET', 'WB_DIGITAL');

-- CreateEnum
CREATE TYPE "OrderStatus" AS ENUM ('PENDING_PAYMENT', 'PAID', 'FULFILLING', 'DELIVERED', 'NEEDS_REVIEW', 'CANCELED', 'REFUNDED');

-- CreateEnum
CREATE TYPE "PaymentStatus" AS ENUM ('PENDING', 'SUCCEEDED', 'CANCELED', 'REFUNDED');

-- CreateEnum
CREATE TYPE "OperationStatus" AS ENUM ('PENDING', 'IN_PROGRESS', 'SUCCEEDED', 'FAILED', 'UNKNOWN');

-- CreateEnum
CREATE TYPE "DeliveryStatus" AS ENUM ('PENDING', 'SENT', 'CONFIRMED', 'FAILED');

-- CreateEnum
CREATE TYPE "JobStatus" AS ENUM ('PENDING', 'RUNNING', 'COMPLETED', 'FAILED');

-- CreateTable
CREATE TABLE "User" (
    "id" UUID NOT NULL,
    "email" VARCHAR(320) NOT NULL,
    "role" "Role" NOT NULL DEFAULT 'BUYER',
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "User_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Session" (
    "id" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "tokenHash" CHAR(64) NOT NULL,
    "expiresAt" TIMESTAMPTZ(3) NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Session_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Plan" (
    "id" UUID NOT NULL,
    "supplier" VARCHAR(32) NOT NULL DEFAULT 'tsim',
    "supplierPlanId" VARCHAR(128) NOT NULL,
    "name" VARCHAR(500) NOT NULL,
    "durationDays" INTEGER NOT NULL,
    "dataAllowanceMb" DECIMAL(18,3),
    "isDaily" BOOLEAN NOT NULL DEFAULT false,
    "canQueryUsage" BOOLEAN NOT NULL DEFAULT false,
    "supportsTopup" BOOLEAN NOT NULL DEFAULT false,
    "scheduledActivation" BOOLEAN NOT NULL DEFAULT false,
    "supplierTimeZone" VARCHAR(64),
    "supplierActive" BOOLEAN NOT NULL DEFAULT false,
    "published" BOOLEAN NOT NULL DEFAULT false,
    "costAmount" DECIMAL(18,6) NOT NULL,
    "costCurrency" CHAR(3) NOT NULL,
    "lastSyncedAt" TIMESTAMPTZ(3),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "Plan_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Country" (
    "code" CHAR(2) NOT NULL,
    "nameRu" VARCHAR(128) NOT NULL,
    "region" VARCHAR(64) NOT NULL,

    CONSTRAINT "Country_pkey" PRIMARY KEY ("code")
);

-- CreateTable
CREATE TABLE "PlanCoverage" (
    "planId" UUID NOT NULL,
    "countryCode" CHAR(2) NOT NULL,
    "operators" TEXT[],

    CONSTRAINT "PlanCoverage_pkey" PRIMARY KEY ("planId","countryCode")
);

-- CreateTable
CREATE TABLE "Price" (
    "id" UUID NOT NULL,
    "planId" UUID NOT NULL,
    "amountMinor" INTEGER NOT NULL,
    "currency" CHAR(3) NOT NULL DEFAULT 'RUB',
    "active" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Price_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Order" (
    "id" UUID NOT NULL,
    "userId" UUID,
    "channel" "Channel" NOT NULL DEFAULT 'WEBSITE',
    "channelAccountId" VARCHAR(128) NOT NULL DEFAULT 'website',
    "externalOrderId" VARCHAR(128),
    "status" "OrderStatus" NOT NULL DEFAULT 'PENDING_PAYMENT',
    "currency" CHAR(3) NOT NULL DEFAULT 'RUB',
    "totalMinor" INTEGER NOT NULL,
    "paidAt" TIMESTAMPTZ(3),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "Order_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "OrderItem" (
    "id" UUID NOT NULL,
    "orderId" UUID NOT NULL,
    "planId" UUID NOT NULL,
    "position" INTEGER NOT NULL,
    "externalItemId" VARCHAR(128),
    "unitIndex" INTEGER NOT NULL DEFAULT 0,
    "planName" VARCHAR(500) NOT NULL,
    "supplierPlanId" VARCHAR(128) NOT NULL,
    "unitPriceMinor" INTEGER NOT NULL,
    "durationDays" INTEGER NOT NULL,
    "dataAllowanceMb" DECIMAL(18,3),
    "isDaily" BOOLEAN NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "OrderItem_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Payment" (
    "id" UUID NOT NULL,
    "orderId" UUID NOT NULL,
    "provider" VARCHAR(32) NOT NULL DEFAULT 'yookassa',
    "providerAccountId" VARCHAR(128) NOT NULL,
    "providerPaymentId" VARCHAR(128),
    "idempotencyKey" UUID NOT NULL,
    "status" "PaymentStatus" NOT NULL DEFAULT 'PENDING',
    "amountMinor" INTEGER NOT NULL,
    "currency" CHAR(3) NOT NULL DEFAULT 'RUB',
    "verifiedAt" TIMESTAMPTZ(3),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "Payment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SupplierOperation" (
    "id" UUID NOT NULL,
    "orderItemId" UUID NOT NULL,
    "supplier" VARCHAR(32) NOT NULL DEFAULT 'tsim',
    "supplierAccountId" VARCHAR(128) NOT NULL,
    "supplierOrderId" VARCHAR(128),
    "status" "OperationStatus" NOT NULL DEFAULT 'PENDING',
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "lastErrorCode" VARCHAR(64),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "SupplierOperation_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Esim" (
    "id" UUID NOT NULL,
    "orderItemId" UUID NOT NULL,
    "supplier" VARCHAR(32) NOT NULL DEFAULT 'tsim',
    "supplierAccountId" VARCHAR(128) NOT NULL,
    "deviceId" VARCHAR(128) NOT NULL,
    "credentialsEncrypted" BYTEA NOT NULL,
    "encryptionKeyVersion" VARCHAR(64) NOT NULL,
    "activatedAt" TIMESTAMPTZ(3),
    "expiresAt" TIMESTAMPTZ(3),
    "usageMb" DECIMAL(18,3),
    "usageUpdatedAt" TIMESTAMPTZ(3),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Esim_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Delivery" (
    "id" UUID NOT NULL,
    "orderItemId" UUID NOT NULL,
    "destination" VARCHAR(32) NOT NULL,
    "status" "DeliveryStatus" NOT NULL DEFAULT 'PENDING',
    "externalReceiptId" VARCHAR(128),
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "lastErrorCode" VARCHAR(64),
    "sentAt" TIMESTAMPTZ(3),
    "confirmedAt" TIMESTAMPTZ(3),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "Delivery_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "WebhookEvent" (
    "id" UUID NOT NULL,
    "provider" VARCHAR(32) NOT NULL,
    "accountId" VARCHAR(128) NOT NULL,
    "dedupKey" VARCHAR(256) NOT NULL,
    "eventType" VARCHAR(128) NOT NULL,
    "referenceId" VARCHAR(128) NOT NULL,
    "receivedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "processedAt" TIMESTAMPTZ(3),

    CONSTRAINT "WebhookEvent_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Outbox" (
    "id" UUID NOT NULL,
    "dedupKey" VARCHAR(256) NOT NULL,
    "topic" VARCHAR(64) NOT NULL,
    "aggregateId" UUID NOT NULL,
    "status" "JobStatus" NOT NULL DEFAULT 'PENDING',
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "availableAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lockedUntil" TIMESTAMPTZ(3),
    "lockToken" UUID,
    "lastErrorCode" VARCHAR(64),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "completedAt" TIMESTAMPTZ(3),

    CONSTRAINT "Outbox_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AuditLog" (
    "id" UUID NOT NULL,
    "actorId" UUID,
    "action" VARCHAR(128) NOT NULL,
    "entityType" VARCHAR(64) NOT NULL,
    "entityId" VARCHAR(128) NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AuditLog_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "MarketplaceOffer" (
    "id" UUID NOT NULL,
    "channel" "Channel" NOT NULL,
    "channelAccountId" VARCHAR(128) NOT NULL,
    "externalOfferId" VARCHAR(128) NOT NULL,
    "planId" UUID NOT NULL,
    "enabled" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "MarketplaceOffer_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "User_email_key" ON "User"("email");

-- CreateIndex
CREATE UNIQUE INDEX "Session_tokenHash_key" ON "Session"("tokenHash");

-- CreateIndex
CREATE INDEX "Session_userId_idx" ON "Session"("userId");

-- CreateIndex
CREATE INDEX "Session_expiresAt_idx" ON "Session"("expiresAt");

-- CreateIndex
CREATE INDEX "Plan_published_supplierActive_idx" ON "Plan"("published", "supplierActive");

-- CreateIndex
CREATE UNIQUE INDEX "Plan_supplier_supplierPlanId_key" ON "Plan"("supplier", "supplierPlanId");

-- CreateIndex
CREATE INDEX "PlanCoverage_countryCode_idx" ON "PlanCoverage"("countryCode");

-- CreateIndex
CREATE INDEX "Price_planId_idx" ON "Price"("planId");

-- CreateIndex
CREATE INDEX "Order_userId_createdAt_idx" ON "Order"("userId", "createdAt");

-- CreateIndex
CREATE INDEX "Order_status_createdAt_idx" ON "Order"("status", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "Order_channel_channelAccountId_externalOrderId_key" ON "Order"("channel", "channelAccountId", "externalOrderId");

-- CreateIndex
CREATE INDEX "OrderItem_planId_idx" ON "OrderItem"("planId");

-- CreateIndex
CREATE UNIQUE INDEX "OrderItem_orderId_position_key" ON "OrderItem"("orderId", "position");

-- CreateIndex
CREATE UNIQUE INDEX "OrderItem_orderId_externalItemId_unitIndex_key" ON "OrderItem"("orderId", "externalItemId", "unitIndex");

-- CreateIndex
CREATE UNIQUE INDEX "Payment_idempotencyKey_key" ON "Payment"("idempotencyKey");

-- CreateIndex
CREATE INDEX "Payment_orderId_idx" ON "Payment"("orderId");

-- CreateIndex
CREATE UNIQUE INDEX "Payment_provider_providerAccountId_providerPaymentId_key" ON "Payment"("provider", "providerAccountId", "providerPaymentId");

-- CreateIndex
CREATE UNIQUE INDEX "SupplierOperation_orderItemId_key" ON "SupplierOperation"("orderItemId");

-- CreateIndex
CREATE INDEX "SupplierOperation_status_createdAt_idx" ON "SupplierOperation"("status", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "SupplierOperation_supplier_supplierAccountId_supplierOrderI_key" ON "SupplierOperation"("supplier", "supplierAccountId", "supplierOrderId");

-- CreateIndex
CREATE UNIQUE INDEX "Esim_orderItemId_key" ON "Esim"("orderItemId");

-- CreateIndex
CREATE UNIQUE INDEX "Esim_supplier_supplierAccountId_deviceId_key" ON "Esim"("supplier", "supplierAccountId", "deviceId");

-- CreateIndex
CREATE INDEX "Delivery_status_createdAt_idx" ON "Delivery"("status", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "Delivery_orderItemId_destination_key" ON "Delivery"("orderItemId", "destination");

-- CreateIndex
CREATE INDEX "WebhookEvent_processedAt_receivedAt_idx" ON "WebhookEvent"("processedAt", "receivedAt");

-- CreateIndex
CREATE UNIQUE INDEX "WebhookEvent_provider_accountId_dedupKey_key" ON "WebhookEvent"("provider", "accountId", "dedupKey");

-- CreateIndex
CREATE UNIQUE INDEX "Outbox_dedupKey_key" ON "Outbox"("dedupKey");

-- CreateIndex
CREATE INDEX "Outbox_status_availableAt_idx" ON "Outbox"("status", "availableAt");

-- CreateIndex
CREATE INDEX "AuditLog_entityType_entityId_createdAt_idx" ON "AuditLog"("entityType", "entityId", "createdAt");

-- CreateIndex
CREATE INDEX "AuditLog_actorId_idx" ON "AuditLog"("actorId");

-- CreateIndex
CREATE INDEX "MarketplaceOffer_planId_idx" ON "MarketplaceOffer"("planId");

-- CreateIndex
CREATE UNIQUE INDEX "MarketplaceOffer_channel_channelAccountId_externalOfferId_key" ON "MarketplaceOffer"("channel", "channelAccountId", "externalOfferId");

-- AddForeignKey
ALTER TABLE "Session" ADD CONSTRAINT "Session_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PlanCoverage" ADD CONSTRAINT "PlanCoverage_planId_fkey" FOREIGN KEY ("planId") REFERENCES "Plan"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PlanCoverage" ADD CONSTRAINT "PlanCoverage_countryCode_fkey" FOREIGN KEY ("countryCode") REFERENCES "Country"("code") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Price" ADD CONSTRAINT "Price_planId_fkey" FOREIGN KEY ("planId") REFERENCES "Plan"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Order" ADD CONSTRAINT "Order_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OrderItem" ADD CONSTRAINT "OrderItem_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "Order"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OrderItem" ADD CONSTRAINT "OrderItem_planId_fkey" FOREIGN KEY ("planId") REFERENCES "Plan"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Payment" ADD CONSTRAINT "Payment_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "Order"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SupplierOperation" ADD CONSTRAINT "SupplierOperation_orderItemId_fkey" FOREIGN KEY ("orderItemId") REFERENCES "OrderItem"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Esim" ADD CONSTRAINT "Esim_orderItemId_fkey" FOREIGN KEY ("orderItemId") REFERENCES "OrderItem"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Delivery" ADD CONSTRAINT "Delivery_orderItemId_fkey" FOREIGN KEY ("orderItemId") REFERENCES "OrderItem"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AuditLog" ADD CONSTRAINT "AuditLog_actorId_fkey" FOREIGN KEY ("actorId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MarketplaceOffer" ADD CONSTRAINT "MarketplaceOffer_planId_fkey" FOREIGN KEY ("planId") REFERENCES "Plan"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- Prisma does not express CHECK constraints or partial unique indexes in its schema.
-- Keep these protections in reviewed SQL migrations (do not replace with db push).
ALTER TABLE "Plan"
  ADD CONSTRAINT "Plan_duration_positive" CHECK ("durationDays" > 0),
  ADD CONSTRAINT "Plan_cost_nonnegative" CHECK ("costAmount" >= 0),
  ADD CONSTRAINT "Plan_allowance_nonnegative" CHECK ("dataAllowanceMb" IS NULL OR "dataAllowanceMb" >= 0),
  ADD CONSTRAINT "Plan_currency_format" CHECK ("costCurrency" ~ '^[A-Z]{3}$');
ALTER TABLE "Country" ADD CONSTRAINT "Country_code_format" CHECK ("code" ~ '^[A-Z]{2}$');
ALTER TABLE "Price"
  ADD CONSTRAINT "Price_amount_positive" CHECK ("amountMinor" > 0),
  ADD CONSTRAINT "Price_currency_format" CHECK ("currency" ~ '^[A-Z]{3}$');
CREATE UNIQUE INDEX "Price_one_active_currency" ON "Price" ("planId", "currency") WHERE "active" = true;
ALTER TABLE "Order"
  ADD CONSTRAINT "Order_total_positive" CHECK ("totalMinor" > 0),
  ADD CONSTRAINT "Order_currency_format" CHECK ("currency" ~ '^[A-Z]{3}$'),
  ADD CONSTRAINT "Order_source_valid" CHECK (
    ("channel" = 'WEBSITE' AND "userId" IS NOT NULL AND "externalOrderId" IS NULL AND "channelAccountId" = 'website') OR
    ("channel" <> 'WEBSITE' AND "externalOrderId" IS NOT NULL)
  );
ALTER TABLE "OrderItem"
  ADD CONSTRAINT "OrderItem_amount_positive" CHECK ("unitPriceMinor" > 0),
  ADD CONSTRAINT "OrderItem_position_nonnegative" CHECK ("position" >= 0 AND "unitIndex" >= 0),
  ADD CONSTRAINT "OrderItem_duration_positive" CHECK ("durationDays" > 0),
  ADD CONSTRAINT "OrderItem_allowance_nonnegative" CHECK ("dataAllowanceMb" IS NULL OR "dataAllowanceMb" >= 0);
ALTER TABLE "Payment"
  ADD CONSTRAINT "Payment_amount_positive" CHECK ("amountMinor" > 0),
  ADD CONSTRAINT "Payment_currency_format" CHECK ("currency" ~ '^[A-Z]{3}$'),
  ADD CONSTRAINT "Payment_success_verified" CHECK (
    "status" NOT IN ('SUCCEEDED', 'REFUNDED') OR ("verifiedAt" IS NOT NULL AND "providerPaymentId" IS NOT NULL)
  );
-- A refunded payment still represents a completed charge; never silently charge that order again.
CREATE UNIQUE INDEX "Payment_one_completed_charge" ON "Payment" ("orderId") WHERE "status" IN ('SUCCEEDED', 'REFUNDED');
ALTER TABLE "SupplierOperation" ADD CONSTRAINT "SupplierOperation_attempts_nonnegative" CHECK ("attempts" >= 0);
ALTER TABLE "Delivery" ADD CONSTRAINT "Delivery_attempts_nonnegative" CHECK ("attempts" >= 0);
ALTER TABLE "Esim"
  ADD CONSTRAINT "Esim_credentials_nonempty" CHECK (octet_length("credentialsEncrypted") > 0 AND length("encryptionKeyVersion") > 0),
  ADD CONSTRAINT "Esim_usage_nonnegative" CHECK ("usageMb" IS NULL OR "usageMb" >= 0);
ALTER TABLE "Outbox" ADD CONSTRAINT "Outbox_attempts_nonnegative" CHECK ("attempts" >= 0);
ALTER TABLE "MarketplaceOffer" ADD CONSTRAINT "MarketplaceOffer_channel_valid" CHECK ("channel" <> 'WEBSITE');
