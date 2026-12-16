-- Personal (non-property) tax paperwork — donation receipts, income statements, private health
-- statements, work-related expenses — filed against an Entity (usually the landlord's own
-- "Individual" entity) and grouped by Australian financial year on the Entity page.
--
-- entityId is ON DELETE SET NULL, not CASCADE: deleting an entity must never silently delete
-- someone's tax records along with it.
CREATE TABLE public.personal_documents (
  id text PRIMARY KEY,
  created_at timestamptz NOT NULL DEFAULT now(),
  owner_id uuid NOT NULL REFERENCES auth.users(id)
    DEFAULT COALESCE(public.effective_owner_id(), public.first_landlord_id()),
  "entityId" text REFERENCES public.entities(id) ON DELETE SET NULL,
  category text NOT NULL,
  title text NOT NULL,
  "documentDate" date NOT NULL,
  amount numeric,
  notes text,
  "fileName" text,
  "fileData" text
);

CREATE INDEX personal_documents_owner_id_idx ON public.personal_documents (owner_id);
CREATE INDEX personal_documents_entity_id_idx ON public.personal_documents ("entityId");

GRANT SELECT, INSERT, UPDATE, DELETE ON public.personal_documents TO authenticated;
GRANT ALL ON public.personal_documents TO service_role;
ALTER TABLE public.personal_documents ENABLE ROW LEVEL SECURITY;
-- Same owner scoping every other tenant-data table uses
-- (20260913120000_owner_aliases_and_shared_access.sql).
CREATE POLICY "owner_full_access" ON public.personal_documents FOR ALL TO authenticated
  USING (owner_id = public.effective_owner_id())
  WITH CHECK (owner_id = public.effective_owner_id());
