-- Dashboard reminders used to live only in each browser's localStorage. Two bugs followed:
-- every tenant invoice was re-added as a reminder whenever the Rental page rendered (so a deleted
-- reminder came straight back), and the Dashboard's stale in-memory copy overwrote "Mark done"
-- from the Rental page. Nothing synced between devices either. Now one owner-scoped table holds:
--   * manual reminders (source = 'manual'), and
--   * the done/dismissed state of invoice reminders (source = 'invoice', one row per invoice,
--     created only once the landlord acts on it). The reminder itself is derived from the invoice.
CREATE TABLE public.reminders (
  id text PRIMARY KEY,
  created_at timestamptz NOT NULL DEFAULT now(),
  owner_id uuid NOT NULL REFERENCES auth.users(id)
    DEFAULT COALESCE(public.effective_owner_id(), public.first_landlord_id()),
  source text NOT NULL DEFAULT 'manual' CHECK (source IN ('manual', 'invoice')),
  title text NOT NULL DEFAULT '',
  "propertyId" text,
  "tenantId" text,
  "dueDate" date,
  "invoiceId" text UNIQUE REFERENCES public.tenant_invoices(id) ON DELETE CASCADE,
  completed boolean NOT NULL DEFAULT false,
  -- An invoice reminder the landlord deleted: kept (not removed) so it is never re-created.
  dismissed boolean NOT NULL DEFAULT false
);

CREATE INDEX reminders_owner_id_idx ON public.reminders (owner_id);

REVOKE ALL ON public.reminders FROM anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.reminders TO authenticated;
GRANT ALL ON public.reminders TO service_role;
ALTER TABLE public.reminders ENABLE ROW LEVEL SECURITY;
CREATE POLICY "owner_full_access" ON public.reminders FOR ALL TO authenticated
  USING (owner_id = public.effective_owner_id())
  WITH CHECK (owner_id = public.effective_owner_id());
