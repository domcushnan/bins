-- Batch 12 (Derbyshire, Nottinghamshire and Lancashire). Live ones verified from Vercel's network.
INSERT INTO bin_councils (gss_code, name, country, adapter_type, base_url, active, scrape_status, notes) VALUES
  ('E07000035', 'Derbyshire Dales District Council', 'england', 'custom', 'https://selfserve.derbyshiredales.gov.uk', true, 'live', 'Schedule step submits the council form; swept at most once a day.'),
  ('E07000172', 'Broxtowe Borough Council', 'england', 'custom', 'https://selfservice.broxtowe.gov.uk', true, 'live', 'Next date per bin only. Form-based lookup; swept at most once a day to be safe.'),
  ('E07000120', 'Hyndburn Borough Council', 'england', 'custom', 'https://itouchvision.app', true, 'live', NULL),
  ('E07000038', 'North East Derbyshire District Council', 'england', 'planned', 'https://www.ne-derbyshire.gov.uk', false, 'error', 'Council site is behind a Cloudflare challenge; no adapter.')
ON CONFLICT (gss_code) DO UPDATE SET
  name = EXCLUDED.name, adapter_type = EXCLUDED.adapter_type, base_url = EXCLUDED.base_url,
  active = EXCLUDED.active, scrape_status = EXCLUDED.scrape_status, notes = EXCLUDED.notes, updated_at = now();
