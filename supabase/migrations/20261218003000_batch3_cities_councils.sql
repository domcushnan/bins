-- Batch 3 (cities): own adapters, verified from Vercel's network.
INSERT INTO bin_councils (gss_code, name, country, adapter_type, base_url, active, scrape_status, notes) VALUES
  ('E07000008', 'Cambridge City Council', 'england', 'custom', 'https://servicelayer3c.azure-api.net', true, 'live', NULL),
  ('E07000148', 'Norwich City Council', 'england', 'whitespace', 'https://bnr-wrp.whitespacews.com', true, 'live', NULL),
  ('E07000178', 'Oxford City Council', 'england', 'custom', 'https://www.oxford.gov.uk', true, 'live', NULL),
  ('E07000240', 'St Albans City and District Council', 'england', 'custom', 'https://gis.stalbans.gov.uk', true, 'live', NULL)
ON CONFLICT (gss_code) DO UPDATE SET
  name = EXCLUDED.name, adapter_type = EXCLUDED.adapter_type, base_url = EXCLUDED.base_url,
  active = EXCLUDED.active, scrape_status = EXCLUDED.scrape_status, notes = EXCLUDED.notes, updated_at = now();
