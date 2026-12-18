-- Batch 11 (Surrey and Essex): own adapters for Runnymede, Spelthorne and Tandridge. Live ones verified from Vercel's network.
INSERT INTO bin_councils (gss_code, name, country, adapter_type, base_url, active, scrape_status, notes) VALUES
  ('E07000212', 'Runnymede Borough Council', 'england', 'custom', 'https://www.runnymede.gov.uk', true, 'live', 'Next date per bin only.'),
  ('E07000213', 'Spelthorne Borough Council', 'england', 'custom', 'https://spelthorne-self.achieveservice.com', true, 'live', 'Next date per bin only.'),
  ('E07000215', 'Tandridge District Council', 'england', 'custom', 'https://tdcws01.tandridge.gov.uk', true, 'live', NULL),
  ('E07000069', 'Castle Point Borough Council', 'england', 'planned', 'https://apps.castlepoint.gov.uk', false, 'planned', 'Lookup is by street name only (no postcode or property search); would need the street-search flow. No adapter.')
ON CONFLICT (gss_code) DO UPDATE SET
  name = EXCLUDED.name, adapter_type = EXCLUDED.adapter_type, base_url = EXCLUDED.base_url,
  active = EXCLUDED.active, scrape_status = EXCLUDED.scrape_status, notes = EXCLUDED.notes, updated_at = now();
