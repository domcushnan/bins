-- Batch 2 (south): own adapters. Live ones verified from Vercel's network;
-- Dorset is cloud-blocked, so inactive.
-- Buckinghamshire and Plymouth get inactive rows with a note.
INSERT INTO bin_councils (gss_code, name, country, adapter_type, base_url, active, scrape_status, notes) VALUES
  ('E06000059', 'Dorset Council', 'england', 'custom', 'https://www.dorsetcouncil.gov.uk', false, 'error', 'Works from a home connection but the council site returns 403 to Vercel; inactive, no workaround.'),
  ('E06000058', 'Bournemouth, Christchurch and Poole Council', 'england', 'custom', 'https://bcpportal.bcpcouncil.gov.uk', true, 'live', NULL),
  ('E06000054', 'Wiltshire Council', 'england', 'custom', 'https://ilambassadorformsprod.azurewebsites.net', true, 'live', NULL),
  ('E06000060', 'Buckinghamshire Council', 'england', 'planned', 'https://connect.buckinghamshire.gov.uk', false, 'error', 'Bin days only available after a reCAPTCHA guest sign-in; no workaround.'),
  ('E06000026', 'Plymouth City Council', 'england', 'planned', 'https://plymouth-self.achieveservice.com', false, 'planned', 'Main site Cloudflare-challenged; Achieve form definition not reachable, so no postcode address lookup yet.')
ON CONFLICT (gss_code) DO UPDATE SET
  name = EXCLUDED.name, adapter_type = EXCLUDED.adapter_type, base_url = EXCLUDED.base_url,
  active = EXCLUDED.active, scrape_status = EXCLUDED.scrape_status, notes = EXCLUDED.notes, updated_at = now();
