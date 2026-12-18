-- Batch 6 (South): own adapters. Live ones verified from Vercel's network.
INSERT INTO bin_councils (gss_code, name, country, adapter_type, base_url, active, scrape_status, notes) VALUES
  ('E07000091', 'New Forest District Council', 'england', 'custom', 'https://forms.newforest.gov.uk', true, 'live', NULL),
  ('E07000177', 'Cherwell District Council', 'england', 'custom', 'https://forms.cherwell.gov.uk', true, 'live', NULL),
  ('E07000040', 'East Devon District Council', 'england', 'custom', 'https://eastdevon.gov.uk', false, 'error', 'Works from a home connection but the council site returns 403 to Vercel; inactive, no workaround.'),
  ('E07000045', 'Teignbridge District Council', 'england', 'custom', 'https://www.teignbridge.gov.uk', false, 'error', 'Works from a home connection but the council site returns 403 to Vercel; inactive, no workaround.')
ON CONFLICT (gss_code) DO UPDATE SET
  name = EXCLUDED.name, adapter_type = EXCLUDED.adapter_type, base_url = EXCLUDED.base_url,
  active = EXCLUDED.active, scrape_status = EXCLUDED.scrape_status, notes = EXCLUDED.notes, updated_at = now();
