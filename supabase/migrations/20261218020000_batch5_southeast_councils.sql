-- Batch 5 (South East): own adapters. Live ones verified from Vercel's network.
INSERT INTO bin_councils (gss_code, name, country, adapter_type, base_url, active, scrape_status, notes) VALUES
  ('E07000227', 'Horsham District Council', 'england', 'custom', 'https://satellite.horsham.gov.uk', true, 'live', NULL),
  ('E07000211', 'Reigate and Banstead Borough Council', 'england', 'custom', 'https://my.reigate-banstead.gov.uk', true, 'live', NULL),
  ('E07000207', 'Elmbridge Borough Council', 'england', 'custom', 'https://elmbridge-self.achieveservice.com', true, 'live', NULL),
  ('E07000115', 'Tonbridge and Malling Borough Council', 'england', 'custom', 'https://www.tmbc.gov.uk', true, 'live', NULL)
ON CONFLICT (gss_code) DO UPDATE SET
  name = EXCLUDED.name, adapter_type = EXCLUDED.adapter_type, base_url = EXCLUDED.base_url,
  active = EXCLUDED.active, scrape_status = EXCLUDED.scrape_status, notes = EXCLUDED.notes, updated_at = now();
