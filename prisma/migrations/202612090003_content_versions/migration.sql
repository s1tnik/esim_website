-- CreateTable
CREATE TABLE "ContentDocument" (
    "key" VARCHAR(64) NOT NULL,
    "revision" INTEGER NOT NULL DEFAULT 0,
    "draftVersionId" UUID,
    "publishedVersionId" UUID,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "ContentDocument_pkey" PRIMARY KEY ("key")
);

-- CreateTable
CREATE TABLE "ContentVersion" (
    "id" UUID NOT NULL,
    "documentKey" VARCHAR(64) NOT NULL,
    "number" INTEGER NOT NULL,
    "payload" JSONB NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ContentVersion_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ContentAction" (
    "id" UUID NOT NULL,
    "documentKey" VARCHAR(64) NOT NULL,
    "versionId" UUID NOT NULL,
    "actorId" UUID NOT NULL,
    "revision" INTEGER NOT NULL,
    "type" VARCHAR(16) NOT NULL,
    "requestKey" UUID NOT NULL,
    "fingerprint" CHAR(64) NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ContentAction_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "ContentVersion_documentKey_createdAt_idx" ON "ContentVersion"("documentKey", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "ContentVersion_documentKey_number_key" ON "ContentVersion"("documentKey", "number");

-- CreateIndex
CREATE UNIQUE INDEX "ContentAction_requestKey_key" ON "ContentAction"("requestKey");

-- CreateIndex
CREATE INDEX "ContentAction_documentKey_createdAt_idx" ON "ContentAction"("documentKey", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "ContentAction_documentKey_revision_key" ON "ContentAction"("documentKey", "revision");

-- AddForeignKey
ALTER TABLE "ContentDocument" ADD CONSTRAINT "ContentDocument_draftVersionId_fkey" FOREIGN KEY ("draftVersionId") REFERENCES "ContentVersion"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ContentDocument" ADD CONSTRAINT "ContentDocument_publishedVersionId_fkey" FOREIGN KEY ("publishedVersionId") REFERENCES "ContentVersion"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ContentVersion" ADD CONSTRAINT "ContentVersion_documentKey_fkey" FOREIGN KEY ("documentKey") REFERENCES "ContentDocument"("key") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ContentAction" ADD CONSTRAINT "ContentAction_documentKey_fkey" FOREIGN KEY ("documentKey") REFERENCES "ContentDocument"("key") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ContentAction" ADD CONSTRAINT "ContentAction_versionId_fkey" FOREIGN KEY ("versionId") REFERENCES "ContentVersion"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ContentAction" ADD CONSTRAINT "ContentAction_actorId_fkey" FOREIGN KEY ("actorId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


ALTER TABLE "ContentDocument" ADD CONSTRAINT "ContentDocument_key_check" CHECK (key IN ('faq', 'installation') AND revision >= 0);
ALTER TABLE "ContentVersion" ADD CONSTRAINT "ContentVersion_payload_check" CHECK (number >= 0 AND jsonb_typeof(payload) = 'object' AND octet_length(payload::text) <= 200000);
ALTER TABLE "ContentAction" ADD CONSTRAINT "ContentAction_type_check" CHECK (type IN ('BASELINE', 'SAVE', 'PUBLISH', 'ROLLBACK') AND revision >= 0);
CREATE FUNCTION prevent_content_history_mutation() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN RAISE EXCEPTION 'Content history is immutable'; END;
$$;
CREATE TRIGGER content_version_immutable BEFORE UPDATE OR DELETE ON "ContentVersion" FOR EACH ROW EXECUTE FUNCTION prevent_content_history_mutation();
CREATE TRIGGER content_action_immutable BEFORE UPDATE OR DELETE ON "ContentAction" FOR EACH ROW EXECUTE FUNCTION prevent_content_history_mutation();
CREATE FUNCTION check_content_pointers() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'UPDATE' AND NEW.revision < OLD.revision THEN RAISE EXCEPTION 'Content revision cannot decrease'; END IF;
  IF NEW."draftVersionId" IS NOT NULL AND NOT EXISTS (SELECT 1 FROM "ContentVersion" WHERE id = NEW."draftVersionId" AND "documentKey" = NEW.key AND number <= NEW.revision) THEN RAISE EXCEPTION 'Wrong draft version'; END IF;
  IF NEW."publishedVersionId" IS NOT NULL AND NOT EXISTS (SELECT 1 FROM "ContentVersion" WHERE id = NEW."publishedVersionId" AND "documentKey" = NEW.key AND number <= NEW.revision) THEN RAISE EXCEPTION 'Wrong published version'; END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER content_document_pointers BEFORE INSERT OR UPDATE ON "ContentDocument" FOR EACH ROW EXECUTE FUNCTION check_content_pointers();
CREATE FUNCTION check_content_action_version() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM "ContentVersion" WHERE id = NEW."versionId" AND "documentKey" = NEW."documentKey") THEN RAISE EXCEPTION 'Wrong content action version'; END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER content_action_version BEFORE INSERT ON "ContentAction" FOR EACH ROW EXECUTE FUNCTION check_content_action_version();
