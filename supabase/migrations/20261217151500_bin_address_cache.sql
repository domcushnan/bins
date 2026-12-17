-- Postcode -> address list cache. Council address lookups are slow and
-- rate-limited, and a postcode's addresses rarely change, so the
-- /api/bins/addresses route keeps each successful list for about a week.
-- Service-role only, like the other bins tables.
CREATE TABLE IF NOT EXISTS bin_address_cache (
  postcode    text PRIMARY KEY,          -- normalised, upper case, single space
  gss_code    text NOT NULL,
  addresses   jsonb NOT NULL,
  fetched_at  timestamptz NOT NULL DEFAULT now(),
  expires_at  timestamptz NOT NULL
);

CREATE INDEX IF NOT EXISTS bin_address_cache_expires_idx ON bin_address_cache (expires_at);

ALTER TABLE bin_address_cache ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON bin_address_cache FROM anon, authenticated;
