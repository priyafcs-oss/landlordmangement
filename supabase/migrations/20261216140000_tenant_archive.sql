-- Archiving a tenant hides them from the Rental Hub without deleting anything; they stay
-- viewable (and restorable) under Assets → property → Tenancy. At archive time the app files a
-- snapshot of the full rental ledger as a PDF (finalStatementFileData — offloaded to Storage by
-- db.ts like every other *FileData field).
ALTER TABLE public.tenants
  ADD COLUMN IF NOT EXISTS "archivedAt" text,
  ADD COLUMN IF NOT EXISTS "finalStatementFileName" text,
  ADD COLUMN IF NOT EXISTS "finalStatementFileData" text;
