-- Schema for the UK bin collection app.
--
-- Four tables, all service-role only (RLS on, no policies): the Next.js
-- server reads and writes them with the service key, browsers never do.
--
-- bin_councils         registry of councils and their adapter health
-- bin_cache            cached schedules per property (UPRN)
-- bin_pdf_schedules    dates parsed from council PDFs / schedule pages
-- bin_adapter_failures append-only log of adapter failures

CREATE TABLE IF NOT EXISTS bin_councils (
  gss_code              TEXT PRIMARY KEY,
  name                  TEXT NOT NULL,
  country               TEXT NOT NULL CHECK (country IN ('wales', 'england', 'scotland', 'northern_ireland')),
  adapter_type          TEXT NOT NULL DEFAULT 'planned'
                        CHECK (adapter_type IN ('playwright', 'bartec', 'whitespace', 'ical', 'custom', 'planned')),
  base_url              TEXT,
  adapter_config        JSONB NOT NULL DEFAULT '{}',
  active                BOOLEAN NOT NULL DEFAULT false,
  last_scraped          TIMESTAMPTZ,
  last_success          TIMESTAMPTZ,
  scrape_status         TEXT NOT NULL DEFAULT 'planned'
                        CHECK (scrape_status IN ('live', 'stale', 'error', 'planned')),
  consecutive_failures  INTEGER NOT NULL DEFAULT 0,
  last_failure_at       TIMESTAMPTZ,
  notes                 TEXT,
  created_at            TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at            TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS bin_cache (
  gss_code    TEXT NOT NULL REFERENCES bin_councils(gss_code),
  uprn        TEXT NOT NULL,
  postcode    TEXT NOT NULL,
  address     TEXT,
  schedule    JSONB NOT NULL DEFAULT '[]',
  cached_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  expires_at  TIMESTAMPTZ NOT NULL DEFAULT now() + INTERVAL '7 days',
  PRIMARY KEY (gss_code, uprn)
);
CREATE INDEX IF NOT EXISTS bin_cache_postcode_idx ON bin_cache (postcode);
CREATE INDEX IF NOT EXISTS bin_cache_expires_idx  ON bin_cache (expires_at);

CREATE TABLE IF NOT EXISTS bin_pdf_schedules (
  id               BIGSERIAL PRIMARY KEY,
  gss_code         TEXT NOT NULL REFERENCES bin_councils(gss_code),
  area             TEXT NOT NULL,
  bin_type         TEXT NOT NULL,
  collection_date  DATE NOT NULL,
  source_url       TEXT,
  ingested_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (gss_code, area, bin_type, collection_date)
);
CREATE INDEX IF NOT EXISTS bin_pdf_schedules_lookup_idx
  ON bin_pdf_schedules (gss_code, area, collection_date);

CREATE TABLE IF NOT EXISTS bin_adapter_failures (
  id                     BIGSERIAL PRIMARY KEY,
  gss_code               TEXT NOT NULL,
  occurred_at            TIMESTAMPTZ NOT NULL DEFAULT now(),
  kind                   TEXT NOT NULL,
  error                  TEXT NOT NULL,
  upstream_status        INTEGER,
  upstream_body_hash     TEXT,
  upstream_body_snippet  TEXT,
  context                JSONB
);
CREATE INDEX IF NOT EXISTS bin_adapter_failures_gss_time_idx
  ON bin_adapter_failures (gss_code, occurred_at DESC);

-- Service role only.
ALTER TABLE bin_councils         ENABLE ROW LEVEL SECURITY;
ALTER TABLE bin_cache            ENABLE ROW LEVEL SECURITY;
ALTER TABLE bin_pdf_schedules    ENABLE ROW LEVEL SECURITY;
ALTER TABLE bin_adapter_failures ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON bin_councils, bin_cache, bin_pdf_schedules, bin_adapter_failures FROM anon, authenticated;
