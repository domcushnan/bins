-- Free beta accounts: sign in by emailed link, one saved address per person,
-- and a private calendar feed. Sign-in is handled by the bins app itself
-- (not Supabase Auth), so these tables are service-role only, like the other
-- bins tables.

CREATE TABLE IF NOT EXISTS bin_users (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email           text NOT NULL UNIQUE,      -- lower case
  calendar_token  text NOT NULL UNIQUE,      -- secret in the calendar feed URL
  created_at      timestamptz NOT NULL DEFAULT now(),
  last_login_at   timestamptz
);

-- One address per person for the beta.
CREATE TABLE IF NOT EXISTS bin_saved_addresses (
  user_id     uuid PRIMARY KEY REFERENCES bin_users (id) ON DELETE CASCADE,
  gss_code    text NOT NULL,
  uprn        text NOT NULL,
  postcode    text NOT NULL,
  address     text NOT NULL,
  updated_at  timestamptz NOT NULL DEFAULT now()
);

-- Single-use sign-in links. Only a SHA-256 hash of the token is stored.
CREATE TABLE IF NOT EXISTS bin_login_tokens (
  token_hash  text PRIMARY KEY,
  email       text NOT NULL,
  created_at  timestamptz NOT NULL DEFAULT now(),
  expires_at  timestamptz NOT NULL,
  used_at     timestamptz
);

CREATE INDEX IF NOT EXISTS bin_login_tokens_expires_idx ON bin_login_tokens (expires_at);

ALTER TABLE bin_users ENABLE ROW LEVEL SECURITY;
ALTER TABLE bin_saved_addresses ENABLE ROW LEVEL SECURITY;
ALTER TABLE bin_login_tokens ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON bin_users, bin_saved_addresses, bin_login_tokens FROM anon, authenticated;
