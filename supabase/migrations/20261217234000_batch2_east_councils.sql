-- Batch 2 (east): own adapters, verified from Vercel's network.
INSERT INTO bin_councils (gss_code, name, country, adapter_type, base_url, active, scrape_status, notes) VALUES
  ('E06000061', 'North Northamptonshire Council', 'england', 'custom', 'https://cms.northnorthants.gov.uk', true, 'live', NULL),
  ('E06000062', 'West Northamptonshire Council', 'england', 'custom', 'https://api.westnorthants.digital', true, 'live', NULL),
  ('E06000012', 'North East Lincolnshire Council', 'england', 'custom', 'https://www.nelincs.gov.uk', true, 'live', NULL),
  ('E06000013', 'North Lincolnshire Council', 'england', 'custom', 'https://m.northlincs.gov.uk', true, 'live', NULL),
  ('E06000034', 'Thurrock Council', 'england', 'custom', 'https://services.thurrock.gov.uk', true, 'live', NULL)
ON CONFLICT (gss_code) DO UPDATE SET
  name = EXCLUDED.name, adapter_type = EXCLUDED.adapter_type, base_url = EXCLUDED.base_url,
  active = EXCLUDED.active, scrape_status = EXCLUDED.scrape_status, notes = EXCLUDED.notes, updated_at = now();
