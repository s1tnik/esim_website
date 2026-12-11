-- Add the device catalogue to the existing owner-only versioned content editor.
ALTER TABLE "ContentDocument" DROP CONSTRAINT "ContentDocument_key_check";
ALTER TABLE "ContentDocument" ADD CONSTRAINT "ContentDocument_key_check" CHECK (
  key IN ('faq', 'installation', 'compatibility', 'about', 'contacts', 'seller', 'offer', 'privacy', 'payment') AND revision >= 0
);
