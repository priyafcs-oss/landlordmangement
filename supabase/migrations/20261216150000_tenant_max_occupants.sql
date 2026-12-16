-- Maximum occupants is a term of each tenancy (a house and a granny flat on one title differ), so
-- it moves from the property to the tenant. properties."maxOccupants" stays as a fallback default.
ALTER TABLE public.tenants ADD COLUMN IF NOT EXISTS "maxOccupants" integer;
