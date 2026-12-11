-- Extend the editor's page allowlist without rewriting any existing version or publication.
ALTER TABLE "ContentDocument" DROP CONSTRAINT "ContentDocument_key_check";
ALTER TABLE "ContentDocument" ADD CONSTRAINT "ContentDocument_key_check" CHECK (
  key IN ('faq', 'installation', 'about', 'contacts', 'seller', 'offer', 'privacy', 'payment') AND revision >= 0
);
