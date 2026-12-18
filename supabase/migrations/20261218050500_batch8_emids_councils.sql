-- Batch 8 (East Midlands): own adapters. Live ones verified from Vercel's network.
INSERT INTO bin_councils (gss_code, name, country, adapter_type, base_url, active, scrape_status, notes) VALUES
  ('E07000170', 'Ashfield District Council', 'england', 'custom', 'https://www.ashfield.gov.uk', true, 'live', NULL),
  ('E07000174', 'Mansfield District Council', 'england', 'custom', 'https://portal.mansfield.gov.uk', true, 'live', NULL),
  ('E07000173', 'Gedling Borough Council', 'england', 'custom', 'https://waste.digital.gedling.gov.uk', true, 'live', 'Schedule step submits the council form; swept at most once a day.'),
  ('E07000036', 'Erewash Borough Council', 'england', 'custom', 'https://www.erewash.gov.uk', true, 'live', NULL)
ON CONFLICT (gss_code) DO UPDATE SET
  name = EXCLUDED.name, adapter_type = EXCLUDED.adapter_type, base_url = EXCLUDED.base_url,
  active = EXCLUDED.active, scrape_status = EXCLUDED.scrape_status, notes = EXCLUDED.notes, updated_at = now();
