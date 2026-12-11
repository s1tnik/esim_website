-- AlterTable
ALTER TABLE "SupplierOperation" ADD COLUMN     "testMode" BOOLEAN;

-- CreateTable
CREATE TABLE "SupplierLedgerAccount" (
    "id" UUID NOT NULL,
    "label" VARCHAR(160) NOT NULL,
    "supplier" VARCHAR(32) NOT NULL,
    "externalAccountId" VARCHAR(128) NOT NULL,
    "currency" CHAR(3) NOT NULL,
    "testMode" BOOLEAN NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SupplierLedgerAccount_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SupplierLedgerEntry" (
    "id" UUID NOT NULL,
    "accountId" UUID NOT NULL,
    "sequence" INTEGER NOT NULL,
    "kind" VARCHAR(24) NOT NULL,
    "amountAtoms" BIGINT NOT NULL,
    "rubCostMinor" BIGINT,
    "valuation" VARCHAR(16) NOT NULL,
    "basisAtoms" BIGINT,
    "basisRubMinor" BIGINT,
    "balanceAtoms" BIGINT NOT NULL,
    "balanceRubMinor" BIGINT,
    "balanceQuality" VARCHAR(16) NOT NULL,
    "observedBalanceAtoms" BIGINT,
    "operationId" UUID,
    "originalPurchaseId" UUID,
    "recordedPlanId" VARCHAR(128),
    "expectedPlanId" VARCHAR(128),
    "packageMatches" BOOLEAN,
    "channel" "Channel",
    "reference" VARCHAR(128) NOT NULL,
    "reason" VARCHAR(1000) NOT NULL,
    "occurredAt" TIMESTAMPTZ(3) NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "actorId" UUID NOT NULL,
    "requestKey" UUID NOT NULL,
    "fingerprint" CHAR(64) NOT NULL,

    CONSTRAINT "SupplierLedgerEntry_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "SupplierLedgerAccount_supplier_externalAccountId_currency_t_key" ON "SupplierLedgerAccount"("supplier", "externalAccountId", "currency", "testMode");

-- CreateIndex
CREATE UNIQUE INDEX "SupplierLedgerEntry_requestKey_key" ON "SupplierLedgerEntry"("requestKey");

-- CreateIndex
CREATE INDEX "SupplierLedgerEntry_accountId_occurredAt_idx" ON "SupplierLedgerEntry"("accountId", "occurredAt");

-- CreateIndex
CREATE INDEX "SupplierLedgerEntry_operationId_kind_idx" ON "SupplierLedgerEntry"("operationId", "kind");

-- CreateIndex
CREATE INDEX "SupplierLedgerEntry_originalPurchaseId_idx" ON "SupplierLedgerEntry"("originalPurchaseId");

-- CreateIndex
CREATE UNIQUE INDEX "SupplierLedgerEntry_accountId_sequence_key" ON "SupplierLedgerEntry"("accountId", "sequence");

-- CreateIndex
CREATE UNIQUE INDEX "SupplierLedgerEntry_accountId_reference_key" ON "SupplierLedgerEntry"("accountId", "reference");

-- AddForeignKey
ALTER TABLE "SupplierLedgerEntry" ADD CONSTRAINT "SupplierLedgerEntry_accountId_fkey" FOREIGN KEY ("accountId") REFERENCES "SupplierLedgerAccount"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SupplierLedgerEntry" ADD CONSTRAINT "SupplierLedgerEntry_operationId_fkey" FOREIGN KEY ("operationId") REFERENCES "SupplierOperation"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SupplierLedgerEntry" ADD CONSTRAINT "SupplierLedgerEntry_originalPurchaseId_fkey" FOREIGN KEY ("originalPurchaseId") REFERENCES "SupplierLedgerEntry"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SupplierLedgerEntry" ADD CONSTRAINT "SupplierLedgerEntry_actorId_fkey" FOREIGN KEY ("actorId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- Only mock provenance is known for historical rows. Other legacy operations remain unclassified.
UPDATE "SupplierOperation" SET "testMode" = true WHERE supplier = 'mock';
ALTER TABLE "SupplierLedgerEntry" ADD CONSTRAINT "SupplierLedgerEntry_values_check" CHECK (
  sequence > 0 AND kind IN ('OPENING','TOPUP','PURCHASE','COMPENSATION','FEE','CREDIT','DEBIT','CHECK')
  AND "amountAtoms" >= 0 AND "balanceAtoms" >= 0 AND (kind IN ('OPENING','CHECK') OR "amountAtoms" > 0)
  AND ("rubCostMinor" IS NULL OR "rubCostMinor" >= 0) AND ("balanceRubMinor" IS NULL OR "balanceRubMinor" >= 0)
  AND valuation IN ('FACT','ESTIMATE','UNKNOWN','NONE') AND "balanceQuality" IN ('FACT','ESTIMATE','UNKNOWN')
  AND ("rubCostMinor" IS NULL) = (valuation IN ('UNKNOWN','NONE'))
  AND ("balanceRubMinor" IS NULL) = ("balanceQuality" = 'UNKNOWN')
  AND (kind = 'COMPENSATION') = ("originalPurchaseId" IS NOT NULL)
  AND (kind = 'CHECK') = ("observedBalanceAtoms" IS NOT NULL)
  AND (kind <> 'CHECK' OR ("amountAtoms" = 0 AND valuation = 'NONE'))
  AND ("observedBalanceAtoms" IS NULL OR "observedBalanceAtoms" >= 0)
  AND ((kind = 'OPENING' AND sequence = 1) OR (kind <> 'OPENING' AND sequence > 1))
);
CREATE FUNCTION prevent_supplier_ledger_mutation() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN RAISE EXCEPTION 'Supplier ledger history is immutable'; END;
$$;
CREATE TRIGGER supplier_ledger_entry_immutable BEFORE UPDATE OR DELETE ON "SupplierLedgerEntry" FOR EACH ROW EXECUTE FUNCTION prevent_supplier_ledger_mutation();
CREATE TRIGGER supplier_ledger_account_immutable BEFORE UPDATE OR DELETE ON "SupplierLedgerAccount" FOR EACH ROW EXECUTE FUNCTION prevent_supplier_ledger_mutation();
CREATE FUNCTION check_supplier_ledger_append() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE previous "SupplierLedgerEntry"%ROWTYPE; original "SupplierLedgerEntry"%ROWTYPE; account "SupplierLedgerAccount"%ROWTYPE; expected bigint;
BEGIN
  SELECT * INTO account FROM "SupplierLedgerAccount" WHERE id = NEW."accountId" FOR UPDATE;
  SELECT * INTO previous FROM "SupplierLedgerEntry" WHERE "accountId" = NEW."accountId" ORDER BY sequence DESC LIMIT 1;
  IF NEW.sequence <> coalesce(previous.sequence, 0) + 1 THEN RAISE EXCEPTION 'Invalid ledger sequence'; END IF;
  IF previous."occurredAt" IS NOT NULL AND NEW."occurredAt" < previous."occurredAt" THEN RAISE EXCEPTION 'Backdated ledger movement'; END IF;
  expected := coalesce(previous."balanceAtoms", 0);
  IF NEW.kind IN ('OPENING','TOPUP','CREDIT','COMPENSATION') THEN expected := expected + NEW."amountAtoms";
  ELSIF NEW.kind IN ('PURCHASE','FEE','DEBIT') THEN expected := expected - NEW."amountAtoms"; END IF;
  IF NEW."balanceAtoms" <> expected THEN RAISE EXCEPTION 'Invalid source balance'; END IF;
  IF NEW."originalPurchaseId" IS NOT NULL THEN
    SELECT * INTO original FROM "SupplierLedgerEntry" WHERE id = NEW."originalPurchaseId";
    IF original.kind <> 'PURCHASE' OR original."accountId" <> NEW."accountId" THEN RAISE EXCEPTION 'Wrong original purchase'; END IF;
    IF coalesce((SELECT sum("amountAtoms") FROM "SupplierLedgerEntry" WHERE "originalPurchaseId" = original.id), 0) + NEW."amountAtoms" > original."amountAtoms" THEN RAISE EXCEPTION 'Excess compensation'; END IF;
  END IF;
  IF NEW."operationId" IS NOT NULL AND NOT EXISTS (SELECT 1 FROM "SupplierOperation" o WHERE o.id = NEW."operationId" AND o.supplier = account.supplier AND o."supplierAccountId" = account."externalAccountId" AND o."testMode" = account."testMode") THEN RAISE EXCEPTION 'Wrong supplier operation scope'; END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER supplier_ledger_append BEFORE INSERT ON "SupplierLedgerEntry" FOR EACH ROW EXECUTE FUNCTION check_supplier_ledger_append();
