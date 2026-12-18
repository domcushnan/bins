-- Batch 9 (Midlands): own adapters, plus rows for adapters already on main.
-- Live ones verified from Vercel's network.
INSERT INTO bin_councils (gss_code, name, country, adapter_type, base_url, active, scrape_status, notes) VALUES
  ('E07000132', 'Hinckley and Bosworth Borough Council', 'england', 'custom', 'https://www.hinckley-bosworth.gov.uk', true, 'live', NULL),
  ('E07000134', 'North West Leicestershire District Council', 'england', 'custom', 'https://my.nwleics.gov.uk', false, 'error', 'Works from a home connection but the council site starts returning 403 to Vercel after a few requests; inactive, no workaround.'),
  ('E07000034', 'Chesterfield Borough Council', 'england', 'custom', 'https://myaccount.chesterfield.gov.uk', true, 'live', NULL),
  ('E07000220', 'Rugby Borough Council', 'england', 'custom', 'https://apps.cloud9technologies.com', true, 'live', NULL),
  ('E07000199', 'Tamworth Borough Council', 'england', 'custom', 'https://www.lichfielddc.gov.uk', true, 'live', 'Shares Lichfield''s Bartec service.'),
  ('E07000234', 'Bromsgrove District Council', 'england', 'custom', 'https://bincollections.bromsgrove.gov.uk', true, 'live', NULL),
  ('E07000235', 'Malvern Hills District Council', 'england', 'custom', 'https://www.malvernhills.gov.uk', true, 'live', NULL),
  ('E07000236', 'Redditch Borough Council', 'england', 'custom', 'https://bincollections.redditchbc.gov.uk', true, 'live', NULL)
ON CONFLICT (gss_code) DO UPDATE SET
  name = EXCLUDED.name, adapter_type = EXCLUDED.adapter_type, base_url = EXCLUDED.base_url,
  active = EXCLUDED.active, scrape_status = EXCLUDED.scrape_status, notes = EXCLUDED.notes, updated_at = now();
