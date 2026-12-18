-- Batch 10 (South): own adapters for Gravesham, Rushmoor and Hart. Live ones verified from Vercel's network.
INSERT INTO bin_councils (gss_code, name, country, adapter_type, base_url, active, scrape_status, notes) VALUES
  ('E07000109', 'Gravesham Borough Council', 'england', 'custom', 'https://my.gravesham.gov.uk', true, 'live', NULL),
  ('E07000092', 'Rushmoor Borough Council', 'england', 'custom', 'https://www.rushmoor.gov.uk', true, 'live', 'Next date per bin only.'),
  ('E07000089', 'Hart District Council', 'england', 'custom', 'https://www.hart.gov.uk', false, 'error', 'Works from a home connection; from Vercel the lookup gets an empty CloudFront 202 (a bot check). Inactive, no workaround.')
ON CONFLICT (gss_code) DO UPDATE SET
  name = EXCLUDED.name, adapter_type = EXCLUDED.adapter_type, base_url = EXCLUDED.base_url,
  active = EXCLUDED.active, scrape_status = EXCLUDED.scrape_status, notes = EXCLUDED.notes, updated_at = now();
