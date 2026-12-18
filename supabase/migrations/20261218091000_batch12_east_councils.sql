-- Batch 12 (Essex, Norfolk and Hertfordshire). Live ones verified from Vercel's network.
INSERT INTO bin_councils (gss_code, name, country, adapter_type, base_url, active, scrape_status, notes) VALUES
  ('E07000074', 'Maldon District Council', 'england', 'custom', 'https://maldon.suez.co.uk', true, 'live', 'Next date per bin only.'),
  ('E07000075', 'Rochford District Council', 'england', 'custom', 'https://www.rochford.gov.uk', true, 'live', NULL),
  ('E07000147', 'North Norfolk District Council', 'england', 'custom', 'https://forms.north-norfolk.gov.uk', true, 'live', 'Next date per bin only.'),
  ('E07000095', 'Broxbourne Borough Council', 'england', 'custom', 'https://www.broxbourne.gov.uk', true, 'live', NULL),
  ('E07000145', 'Great Yarmouth Borough Council', 'england', 'planned', 'https://myaccount.great-yarmouth.gov.uk', false, 'error', 'Council site and lookup are behind a Cloudflare challenge; no adapter.')
ON CONFLICT (gss_code) DO UPDATE SET
  name = EXCLUDED.name, adapter_type = EXCLUDED.adapter_type, base_url = EXCLUDED.base_url,
  active = EXCLUDED.active, scrape_status = EXCLUDED.scrape_status, notes = EXCLUDED.notes, updated_at = now();
