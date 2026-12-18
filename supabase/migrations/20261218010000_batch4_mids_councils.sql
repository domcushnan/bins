-- Batch 4 (Midlands / North West): own adapters. Live ones verified from Vercel's network;
-- Lancaster and Wealden are cloud-blocked, so inactive.
INSERT INTO bin_councils (gss_code, name, country, adapter_type, base_url, active, scrape_status, notes) VALUES
  ('E07000130', 'Charnwood Borough Council', 'england', 'custom', 'https://my.charnwood.gov.uk', true, 'live', NULL),
  ('E07000121', 'Lancaster City Council', 'england', 'whitespace', 'https://lcc-wrp.whitespacews.com', false, 'error', 'Works from a home connection but the Whitespace portal returns 403 to Vercel; inactive, no workaround.'),
  ('E07000081', 'Gloucester City Council', 'england', 'custom', 'https://gloucester-self.achieveservice.com', true, 'live', NULL),
  ('E07000065', 'Wealden District Council', 'england', 'custom', 'https://www.wealden.gov.uk', false, 'error', 'Works from a home connection but the council site returns 403 to Vercel; inactive, no workaround.'),
  ('E07000123', 'Preston City Council', 'england', 'planned', 'https://selfservice.preston.gov.uk', false, 'error', 'Bin lookup is behind bot protection that serves a CAPTCHA; no workaround.')
ON CONFLICT (gss_code) DO UPDATE SET
  name = EXCLUDED.name, adapter_type = EXCLUDED.adapter_type, base_url = EXCLUDED.base_url,
  active = EXCLUDED.active, scrape_status = EXCLUDED.scrape_status, notes = EXCLUDED.notes, updated_at = now();
