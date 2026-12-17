-- One row per postcode tried by the background postcode sweep. Lets us see
-- which councils work for real postcodes without anyone's computer being on.
-- Service-role only, like the other bins tables.
CREATE TABLE IF NOT EXISTS bin_probe_results (
  id           bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  run_at       timestamptz NOT NULL DEFAULT now(),
  gss_code     text NOT NULL,
  postcode     text NOT NULL,
  source       text NOT NULL CHECK (source IN ('probe', 'random')),
  outcome      text NOT NULL,
  failed_at    text,
  error        text,
  addresses    integer,
  collections  integer,
  duration_ms  integer
);

CREATE INDEX IF NOT EXISTS bin_probe_results_gss_run_idx ON bin_probe_results (gss_code, run_at DESC);
CREATE INDEX IF NOT EXISTS bin_probe_results_run_idx ON bin_probe_results (run_at DESC);

ALTER TABLE bin_probe_results ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON bin_probe_results FROM anon, authenticated;
