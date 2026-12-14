ALTER TABLE "ContentVersion"
  DROP CONSTRAINT "ContentVersion_payload_check",
  ADD CONSTRAINT "ContentVersion_payload_check"
    CHECK (number >= 0 AND jsonb_typeof(payload) = 'object');
