-- Batch 10 (Lincolnshire and Leicestershire): own adapters for West Lindsey and Melton; rows for challenge-blocked councils. Live ones verified from Vercel's network.
INSERT INTO bin_councils (gss_code, name, country, adapter_type, base_url, active, scrape_status, notes) VALUES
  ('E07000142', 'West Lindsey District Council', 'england', 'custom', 'https://wlnk.statmap.co.uk', true, 'live', NULL),
  ('E07000133', 'Melton Borough Council', 'england', 'custom', 'https://my.melton.gov.uk', true, 'live', NULL),
  ('E07000139', 'North Kesteven District Council', 'england', 'planned', 'https://www.n-kesteven.org.uk', false, 'error', 'Full schedule page is behind a Cloudflare challenge; no adapter.'),
  ('E07000136', 'Boston Borough Council', 'england', 'planned', 'https://www.boston.gov.uk', false, 'error', 'Whole site is behind a Cloudflare challenge; no adapter.'),
  ('E07000140', 'South Holland District Council', 'england', 'planned', 'https://www.sholland.gov.uk', false, 'error', 'Address lookup is behind a Cloudflare challenge; no adapter.')
ON CONFLICT (gss_code) DO UPDATE SET
  name = EXCLUDED.name, adapter_type = EXCLUDED.adapter_type, base_url = EXCLUDED.base_url,
  active = EXCLUDED.active, scrape_status = EXCLUDED.scrape_status, notes = EXCLUDED.notes, updated_at = now();
