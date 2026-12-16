-- Per-property list of the bills expected every financial year (council quarterly, land tax
-- yearly, water quarterly, insurance, ...) plus which ones don't apply ("not taken"), used by the
-- FY bills tracker on the property Overview. NULL = use the app's defaults.
ALTER TABLE public.properties ADD COLUMN IF NOT EXISTS "billSchedule" jsonb;
