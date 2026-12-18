-- Batch 7 (South): own adapters. Live ones verified from Vercel's network.
INSERT INTO bin_councils (gss_code, name, country, adapter_type, base_url, active, scrape_status, notes) VALUES
  ('E07000093', 'Test Valley Borough Council', 'england', 'custom', 'https://iweb.itouchvision.com', true, 'live', NULL),
  ('E07000094', 'Winchester City Council', 'england', 'custom', 'https://iweb.itouchvision.com', true, 'live', NULL),
  ('E07000085', 'East Hampshire District Council', 'england', 'custom', 'https://maps.easthants.gov.uk', true, 'live', 'Rubbish and recycling from the council calendar PDFs; food and garden not included.'),
  ('E07000226', 'Crawley Borough Council', 'england', 'custom', 'https://my.crawley.gov.uk', true, 'live', NULL),
  ('E07000086', 'Eastleigh Borough Council', 'england', 'planned', 'https://www.eastleigh.gov.uk', false, 'error', 'Bin lookup serves a Cloudflare challenge to plain requests; no workaround.'),
  ('E07000225', 'Chichester District Council', 'england', 'planned', 'https://www.chichester.gov.uk', false, 'error', 'Bin lookup serves a Cloudflare challenge to plain requests; no workaround.')
ON CONFLICT (gss_code) DO UPDATE SET
  name = EXCLUDED.name, adapter_type = EXCLUDED.adapter_type, base_url = EXCLUDED.base_url,
  active = EXCLUDED.active, scrape_status = EXCLUDED.scrape_status, notes = EXCLUDED.notes, updated_at = now();
