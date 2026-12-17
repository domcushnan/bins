-- Sign-up asks people to accept the terms, and lets them type an address the
-- council's list doesn't show. Additive only.

-- Which terms the person agreed to, and when.
ALTER TABLE bin_users ADD COLUMN IF NOT EXISTS terms_version text;
ALTER TABLE bin_users ADD COLUMN IF NOT EXISTS terms_accepted_at timestamptz;

-- Carries the acceptance from the sign-in form to account creation.
ALTER TABLE bin_login_tokens ADD COLUMN IF NOT EXISTS terms_version text;

-- 'council': picked from the council's list (gss_code + uprn give bin days).
-- 'typed': entered by the person; no council property ID, so no bin days.
ALTER TABLE bin_saved_addresses ADD COLUMN IF NOT EXISTS source text NOT NULL DEFAULT 'council';
ALTER TABLE bin_saved_addresses ALTER COLUMN gss_code DROP NOT NULL;
ALTER TABLE bin_saved_addresses ALTER COLUMN uprn DROP NOT NULL;
DO $$ BEGIN
  ALTER TABLE bin_saved_addresses ADD CONSTRAINT bin_saved_addresses_source_check
    CHECK (source IN ('council', 'typed') AND (source = 'typed' OR (gss_code IS NOT NULL AND uprn IS NOT NULL)));
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
