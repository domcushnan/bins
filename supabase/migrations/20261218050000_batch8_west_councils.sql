-- Batch 8 (West): own adapters. Live ones verified from Vercel's network.
INSERT INTO bin_councils (gss_code, name, country, adapter_type, base_url, active, scrape_status, notes) VALUES
  ('E07000078', 'Cheltenham Borough Council', 'england', 'custom', 'https://cheltenham-host01.oncreate.app', true, 'live', 'Schedule step saves records at the council; swept at most once a day.'),
  ('E07000082', 'Stroud District Council', 'england', 'custom', 'https://www.stroud.gov.uk', true, 'live', NULL),
  ('E07000083', 'Tewkesbury Borough Council', 'england', 'custom', 'https://api-2.tewkesbury.gov.uk', true, 'live', NULL),
  ('E07000239', 'Wyre Forest District Council', 'england', 'custom', 'https://forms.wyreforestdc.gov.uk', true, 'live', NULL),
  ('E07000237', 'Worcester City Council', 'england', 'custom', 'https://selfserve.worcester.gov.uk', true, 'live', NULL)
ON CONFLICT (gss_code) DO UPDATE SET
  name = EXCLUDED.name, adapter_type = EXCLUDED.adapter_type, base_url = EXCLUDED.base_url,
  active = EXCLUDED.active, scrape_status = EXCLUDED.scrape_status, notes = EXCLUDED.notes, updated_at = now();
