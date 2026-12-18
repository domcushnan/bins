-- Batch 5 (East): own adapters. Live ones verified from Vercel's network.
INSERT INTO bin_councils (gss_code, name, country, adapter_type, base_url, active, scrape_status, notes) VALUES
  ('E07000202', 'Ipswich Borough Council', 'england', 'custom', 'https://app.ipswich.gov.uk', false, 'error', 'Works from a home connection but the council site does not answer Vercel; inactive, no workaround.'),
  ('E07000076', 'Tendring District Council', 'england', 'custom', 'https://tendring-self.achieveservice.com', true, 'live', NULL),
  ('E07000067', 'Braintree District Council', 'england', 'custom', 'https://www.braintree.gov.uk', true, 'live', NULL),
  ('E07000072', 'Epping Forest District Council', 'england', 'custom', 'https://eppingforestdc-self.achieveservice.com', true, 'live', NULL)
ON CONFLICT (gss_code) DO UPDATE SET
  name = EXCLUDED.name, adapter_type = EXCLUDED.adapter_type, base_url = EXCLUDED.base_url,
  active = EXCLUDED.active, scrape_status = EXCLUDED.scrape_status, notes = EXCLUDED.notes, updated_at = now();
