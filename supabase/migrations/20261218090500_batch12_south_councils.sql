-- Batch 12 (Devon, Hertfordshire and Surrey). Live ones verified from Vercel's network.
INSERT INTO bin_councils (gss_code, name, country, adapter_type, base_url, active, scrape_status, notes) VALUES
  ('E07000042', 'Mid Devon District Council', 'england', 'custom', 'https://my.middevon.gov.uk', true, 'live', 'Next date per bin only.'),
  ('E07000102', 'Three Rivers District Council', 'england', 'custom', 'https://my.threerivers.gov.uk', true, 'live', NULL),
  ('E07000208', 'Epsom and Ewell Borough Council', 'england', 'custom', 'https://iweb.itouchvision.com', true, 'live', NULL),
  ('E07000214', 'Surrey Heath Borough Council', 'england', 'custom', 'https://surreyheath.hub.xmap.cloud', false, 'error', 'Works from a home connection; from Vercel the collections API answers 403. Inactive, no workaround.')
ON CONFLICT (gss_code) DO UPDATE SET
  name = EXCLUDED.name, adapter_type = EXCLUDED.adapter_type, base_url = EXCLUDED.base_url,
  active = EXCLUDED.active, scrape_status = EXCLUDED.scrape_status, notes = EXCLUDED.notes, updated_at = now();
