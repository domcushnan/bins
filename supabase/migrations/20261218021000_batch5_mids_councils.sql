-- Batch 5 (Midlands): own adapters. Live ones verified from Vercel's network.
INSERT INTO bin_councils (gss_code, name, country, adapter_type, base_url, active, scrape_status, notes) VALUES
  ('E07000222', 'Warwick District Council', 'england', 'custom', 'https://estates7.warwickdc.gov.uk', true, 'live', NULL),
  ('E07000175', 'Newark and Sherwood District Council', 'england', 'custom', 'https://app.newark-sherwooddc.gov.uk', true, 'live', NULL),
  ('E07000194', 'Lichfield District Council', 'england', 'custom', 'https://www.lichfielddc.gov.uk', true, 'live', NULL),
  ('E07000221', 'Stratford-on-Avon District Council', 'england', 'planned', 'https://www.stratford.gov.uk', false, 'error', 'Address API returns 401 to plain requests; no workaround.'),
  ('E07000171', 'Bassetlaw District Council', 'england', 'planned', 'https://api.eu.recollect.net', false, 'planned', 'ReCollect address endpoint answers 401; adapter held back pending a decision.')
ON CONFLICT (gss_code) DO UPDATE SET
  name = EXCLUDED.name, adapter_type = EXCLUDED.adapter_type, base_url = EXCLUDED.base_url,
  active = EXCLUDED.active, scrape_status = EXCLUDED.scrape_status, notes = EXCLUDED.notes, updated_at = now();
