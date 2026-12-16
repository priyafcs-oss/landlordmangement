-- Supabase's default privileges gave anon table access to personal_documents on creation. RLS
-- already returns zero rows to anon (its only policy is TO authenticated), but every other
-- tenant-data table has anon revoked outright — match them.
REVOKE ALL ON public.personal_documents FROM anon;
