-- Batch 2 (north): own adapters. Live ones verified from Vercel's network;
-- Blackburn and Blackpool are cloud-blocked, so inactive.
INSERT INTO bin_councils (gss_code, name, country, adapter_type, base_url, active, scrape_status, notes) VALUES
  ('E06000065', 'North Yorkshire Council', 'england', 'custom', 'https://www.northyorks.gov.uk', true, 'live', NULL),
  ('E06000063', 'Cumberland Council', 'england', 'custom', 'https://www.cumberland.gov.uk', true, 'live', NULL),
  ('E06000064', 'Westmorland and Furness Council', 'england', 'custom', 'https://www.westmorlandandfurness.gov.uk', true, 'live', NULL),
  ('E06000008', 'Blackburn with Darwen Borough Council', 'england', 'custom', 'https://blackburn.gov.uk', false, 'error', 'Works from a home connection but the council site refuses connections from Vercel; inactive, no workaround.'),
  ('E06000009', 'Blackpool Council', 'england', 'custom', 'https://selfservice.blackpool.gov.uk', false, 'error', 'Works from a home connection but the self-service host refuses connections from Vercel; inactive, no workaround.')
ON CONFLICT (gss_code) DO UPDATE SET
  name = EXCLUDED.name, adapter_type = EXCLUDED.adapter_type, base_url = EXCLUDED.base_url,
  active = EXCLUDED.active, scrape_status = EXCLUDED.scrape_status, notes = EXCLUDED.notes, updated_at = now();
