-- Batch 6 (Midlands and north): own adapters. Live ones verified from Vercel's network.
INSERT INTO bin_councils (gss_code, name, country, adapter_type, base_url, active, scrape_status, notes) VALUES
  ('E07000141', 'South Kesteven District Council', 'england', 'custom', 'https://selfservice.southkesteven.gov.uk', true, 'live', NULL),
  ('E07000197', 'Stafford Borough Council', 'england', 'custom', 'https://www.staffordbc.gov.uk', true, 'live', NULL),
  ('E07000099', 'North Hertfordshire District Council', 'england', 'custom', 'https://waste.nc.north-herts.gov.uk', true, 'live', NULL),
  ('E07000238', 'Wychavon District Council', 'england', 'custom', 'https://selfservice.wychavon.gov.uk', true, 'live', NULL),
  ('E07000137', 'East Lindsey District Council', 'england', 'planned', 'https://www.e-lindsey.gov.uk', false, 'error', 'Bin lookup serves a Cloudflare challenge to plain requests; no workaround.'),
  ('E07000219', 'Nuneaton and Bedworth Borough Council', 'england', 'planned', 'https://www.nuneatonandbedworth.gov.uk', false, 'planned', 'No postcode lookup; dates only in colour-coded PDF calendars. No adapter.')
ON CONFLICT (gss_code) DO UPDATE SET
  name = EXCLUDED.name, adapter_type = EXCLUDED.adapter_type, base_url = EXCLUDED.base_url,
  active = EXCLUDED.active, scrape_status = EXCLUDED.scrape_status, notes = EXCLUDED.notes, updated_at = now();
