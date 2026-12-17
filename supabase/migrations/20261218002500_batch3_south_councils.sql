-- Batch 3 (south): own adapters. Live ones verified from Vercel's network;
-- Exeter is cloud-blocked, so inactive.
INSERT INTO bin_councils (gss_code, name, country, adapter_type, base_url, active, scrape_status, notes) VALUES
  ('E07000084', 'Basingstoke and Deane Borough Council', 'england', 'custom', 'https://www.basingstoke.gov.uk', true, 'live', NULL),
  ('E07000223', 'Adur District Council', 'england', 'custom', 'https://www.adur-worthing.gov.uk', true, 'live', NULL),
  ('E07000229', 'Worthing Borough Council', 'england', 'custom', 'https://www.adur-worthing.gov.uk', true, 'live', NULL),
  ('E07000041', 'Exeter City Council', 'england', 'custom', 'https://exeter.gov.uk', false, 'error', 'Works from a home connection but the address finder returns 403 to Vercel; inactive, no workaround.')
ON CONFLICT (gss_code) DO UPDATE SET
  name = EXCLUDED.name, adapter_type = EXCLUDED.adapter_type, base_url = EXCLUDED.base_url,
  active = EXCLUDED.active, scrape_status = EXCLUDED.scrape_status, notes = EXCLUDED.notes, updated_at = now();
