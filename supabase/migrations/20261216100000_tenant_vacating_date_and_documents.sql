-- `vacatingDate` was added to the Tenant type and the tenant form (commit 02126f5) without a
-- matching column. PostgREST rejects an update that names an unknown column, so every tenant save
-- that carried a vacating date failed as a whole — the date (and every other edit in that same
-- save) never reached the database.
ALTER TABLE public.tenants
  ADD COLUMN IF NOT EXISTS "vacatingDate" text,
  -- Application-time paperwork filed against the tenant (ID, income proof, references, ...):
  -- [{ id, category, name, data, uploadedAt }]. `data` is offloaded to Storage by db.ts the same
  -- way every other {name, data} attachment array is.
  ADD COLUMN IF NOT EXISTS "tenantDocuments" jsonb;
