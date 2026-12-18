-- Batch 6 (East): own adapters. Live ones verified from Vercel's network.
INSERT INTO bin_councils (gss_code, name, country, adapter_type, base_url, active, scrape_status, notes) VALUES
  ('E07000244', 'East Suffolk Council', 'england', 'custom', 'https://my.eastsuffolk.gov.uk', true, 'live', NULL),
  ('E07000245', 'West Suffolk Council', 'england', 'custom', 'https://maps.westsuffolk.gov.uk', true, 'live', NULL),
  ('E07000143', 'Breckland District Council', 'england', 'custom', 'https://www.breckland.gov.uk', false, 'error', 'Works from a home connection but the council site returns 403 to Vercel; inactive, no workaround.'),
  ('E07000114', 'Thanet District Council', 'england', 'custom', 'https://www.thanet.gov.uk', true, 'live', NULL)
ON CONFLICT (gss_code) DO UPDATE SET
  name = EXCLUDED.name, adapter_type = EXCLUDED.adapter_type, base_url = EXCLUDED.base_url,
  active = EXCLUDED.active, scrape_status = EXCLUDED.scrape_status, notes = EXCLUDED.notes, updated_at = now();
