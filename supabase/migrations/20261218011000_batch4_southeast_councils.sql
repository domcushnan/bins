-- Batch 4 (South East): own adapters. Live ones verified from Vercel's network;
-- Mid Sussex is cloud-blocked, so inactive.
INSERT INTO bin_councils (gss_code, name, country, adapter_type, base_url, active, scrape_status, notes) VALUES
  ('E07000224', 'Arun District Council', 'england', 'custom', 'https://www1.arun.gov.uk', true, 'live', NULL),
  ('E07000228', 'Mid Sussex District Council', 'england', 'whitespace', 'https://waste.services.midsussex.gov.uk', false, 'error', 'Works from a home connection but the Whitespace portal returns 403 to Vercel; inactive, no workaround.'),
  ('E07000110', 'Maidstone Borough Council', 'england', 'custom', 'https://my.maidstone.gov.uk', true, 'live', NULL),
  ('E07000113', 'Swale Borough Council', 'england', 'planned', 'https://swale.gov.uk', false, 'error', 'Bin lookup serves a Cloudflare challenge to plain requests; no workaround.'),
  ('E07000209', 'Guildford Borough Council', 'england', 'planned', 'https://my.guildford.gov.uk', false, 'planned', 'Lookup is a Salesforce Experience Cloud component that needs a browser; no adapter yet.')
ON CONFLICT (gss_code) DO UPDATE SET
  name = EXCLUDED.name, adapter_type = EXCLUDED.adapter_type, base_url = EXCLUDED.base_url,
  active = EXCLUDED.active, scrape_status = EXCLUDED.scrape_status, notes = EXCLUDED.notes, updated_at = now();
