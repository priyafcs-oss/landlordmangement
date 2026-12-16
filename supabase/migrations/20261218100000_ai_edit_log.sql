-- Every change the AI Assistant makes — always one the landlord approved with Apply — is logged
-- here with the value before and after, so it can be reviewed and undone (AI change log on the AI
-- Assistant page). Owner-scoped like every other table.
CREATE TABLE public.ai_edit_log (
  id text PRIMARY KEY,
  created_at timestamptz NOT NULL DEFAULT now(),
  owner_id uuid NOT NULL REFERENCES auth.users(id)
    DEFAULT COALESCE(public.effective_owner_id(), public.first_landlord_id()),
  kind text NOT NULL DEFAULT 'update_field',
  "tableName" text NOT NULL,
  "recordId" text NOT NULL,
  field text,
  "oldValue" jsonb,
  "newValue" jsonb,
  -- Anything else needed to undo it (e.g. the tenant invoice a recharge created).
  extra jsonb,
  summary text NOT NULL DEFAULT '',
  reason text,
  "undoneAt" timestamptz
);

CREATE INDEX ai_edit_log_owner_id_idx ON public.ai_edit_log (owner_id);

REVOKE ALL ON public.ai_edit_log FROM anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.ai_edit_log TO authenticated;
GRANT ALL ON public.ai_edit_log TO service_role;
ALTER TABLE public.ai_edit_log ENABLE ROW LEVEL SECURITY;
CREATE POLICY "owner_full_access" ON public.ai_edit_log FOR ALL TO authenticated
  USING (owner_id = public.effective_owner_id())
  WITH CHECK (owner_id = public.effective_owner_id());
