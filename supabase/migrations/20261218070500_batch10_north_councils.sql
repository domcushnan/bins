-- Batch 10 (Lancashire and Leicestershire). Verified from Vercel's network.
INSERT INTO bin_councils (gss_code, name, country, adapter_type, base_url, active, scrape_status, notes) VALUES
  ('E07000118', 'Chorley Council', 'england', 'custom', 'https://forms.chorleysouthribble.gov.uk', true, 'live', 'Next date per bin only. Some properties get an error from the council''s round lookup.'),
  ('E07000126', 'South Ribble Borough Council', 'england', 'custom', 'https://forms.chorleysouthribble.gov.uk', true, 'live', 'Next date per bin only. Some properties get an error from the council''s round lookup.'),
  ('E07000128', 'Wyre Council', 'england', 'custom', 'https://www.wyre.gov.uk', true, 'live', NULL),
  ('E07000129', 'Blaby District Council', 'england', 'custom', 'https://my.blaby.gov.uk', true, 'live', NULL),
  ('E07000117', 'Burnley Borough Council', 'england', 'planned', 'https://your.burnley.gov.uk', false, 'planned', 'Bin day form needs a council account; no adapter.')
ON CONFLICT (gss_code) DO UPDATE SET
  name = EXCLUDED.name, adapter_type = EXCLUDED.adapter_type, base_url = EXCLUDED.base_url,
  active = EXCLUDED.active, scrape_status = EXCLUDED.scrape_status, notes = EXCLUDED.notes, updated_at = now();
