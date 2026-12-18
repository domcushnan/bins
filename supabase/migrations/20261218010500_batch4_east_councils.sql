-- Batch 4 (East): own adapters, verified from Vercel's network.
INSERT INTO bin_councils (gss_code, name, country, adapter_type, base_url, active, scrape_status, notes) VALUES
  ('E07000012', 'South Cambridgeshire District Council', 'england', 'custom', 'https://servicelayer3c.azure-api.net', true, 'live', NULL),
  ('E07000011', 'Huntingdonshire District Council', 'england', 'custom', 'https://servicelayer3c.azure-api.net', true, 'live', NULL),
  ('E07000242', 'East Hertfordshire District Council', 'england', 'custom', 'https://eastherts-self.achieveservice.com', true, 'live', NULL),
  ('E07000096', 'Dacorum Borough Council', 'england', 'custom', 'https://webapps.dacorum.gov.uk', true, 'live', NULL)
ON CONFLICT (gss_code) DO UPDATE SET
  name = EXCLUDED.name, adapter_type = EXCLUDED.adapter_type, base_url = EXCLUDED.base_url,
  active = EXCLUDED.active, scrape_status = EXCLUDED.scrape_status, notes = EXCLUDED.notes, updated_at = now();
