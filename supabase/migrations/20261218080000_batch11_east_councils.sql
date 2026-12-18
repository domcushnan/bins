-- Batch 11 (East Sussex and Essex): own adapters for Eastbourne, Lewes and Harlow. Live ones verified from Vercel's network.
INSERT INTO bin_councils (gss_code, name, country, adapter_type, base_url, active, scrape_status, notes) VALUES
  ('E07000061', 'Eastbourne Borough Council', 'england', 'custom', 'https://environmentfirst.co.uk', true, 'live', NULL),
  ('E07000063', 'Lewes District Council', 'england', 'custom', 'https://environmentfirst.co.uk', true, 'live', NULL),
  ('E07000073', 'Harlow Council', 'england', 'custom', 'https://selfserve.harlow.gov.uk', true, 'live', NULL),
  ('E07000010', 'Fenland District Council', 'england', 'planned', 'https://www.fenland.gov.uk', false, 'error', 'Council site is behind a Cloudflare challenge; the only reachable data is a third-party API we could not confirm belongs to the council. No adapter.'),
  ('E07000009', 'East Cambridgeshire District Council', 'england', 'planned', 'https://www.eastcambs.gov.uk', false, 'error', 'Council site answers 403 to plain requests; no adapter.')
ON CONFLICT (gss_code) DO UPDATE SET
  name = EXCLUDED.name, adapter_type = EXCLUDED.adapter_type, base_url = EXCLUDED.base_url,
  active = EXCLUDED.active, scrape_status = EXCLUDED.scrape_status, notes = EXCLUDED.notes, updated_at = now();
