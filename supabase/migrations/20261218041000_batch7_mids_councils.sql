-- Batch 7 (Midlands): own adapters. Live ones verified from Vercel's network.
INSERT INTO bin_councils (gss_code, name, country, adapter_type, base_url, active, scrape_status, notes) VALUES
  ('E07000032', 'Amber Valley Borough Council', 'england', 'custom', 'https://info.ambervalley.gov.uk', true, 'live', NULL),
  ('E07000176', 'Rushcliffe Borough Council', 'england', 'custom', 'https://selfservice.rushcliffe.gov.uk', true, 'live', 'Schedule step submits the council form; swept at most once a day.'),
  ('E07000195', 'Newcastle-under-Lyme Borough Council', 'england', 'custom', 'https://www.newcastle-staffs.gov.uk', true, 'live', NULL),
  ('E07000193', 'East Staffordshire Borough Council', 'england', 'custom', 'https://www.eaststaffsbc.gov.uk', false, 'error', 'Works from a home connection but the council site does not answer Vercel; inactive, no workaround.')
ON CONFLICT (gss_code) DO UPDATE SET
  name = EXCLUDED.name, adapter_type = EXCLUDED.adapter_type, base_url = EXCLUDED.base_url,
  active = EXCLUDED.active, scrape_status = EXCLUDED.scrape_status, notes = EXCLUDED.notes, updated_at = now();
