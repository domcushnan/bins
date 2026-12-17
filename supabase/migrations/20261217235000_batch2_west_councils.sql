-- Batch 2 (west): own adapters, verified from Vercel's network.
-- Warrington and Shropshire get inactive rows with a note.
INSERT INTO bin_councils (gss_code, name, country, adapter_type, base_url, active, scrape_status, notes) VALUES
  ('E06000049', 'Cheshire East Council', 'england', 'custom', 'https://online.cheshireeast.gov.uk', true, 'live', NULL),
  ('E06000050', 'Cheshire West and Chester Council', 'england', 'custom', 'https://my.cheshirewestandchester.gov.uk', true, 'live', NULL),
  ('E06000020', 'Telford and Wrekin Council', 'england', 'custom', 'https://dac.telford.gov.uk', true, 'live', NULL),
  ('E06000019', 'Herefordshire Council', 'england', 'custom', 'https://www.herefordshire.gov.uk', true, 'live', NULL),
  ('E06000007', 'Warrington Borough Council', 'england', 'planned', 'https://www.warrington.gov.uk', false, 'error', 'Bin lookup page serves a Cloudflare challenge to cloud requests; no workaround.'),
  ('E06000051', 'Shropshire Council', 'england', 'planned', 'https://bins.shropshire.gov.uk', false, 'planned', 'Adapter held back: the bins API expects an x-recaptcha-token header; awaiting a decision before use.')
ON CONFLICT (gss_code) DO UPDATE SET
  name = EXCLUDED.name, adapter_type = EXCLUDED.adapter_type, base_url = EXCLUDED.base_url,
  active = EXCLUDED.active, scrape_status = EXCLUDED.scrape_status, notes = EXCLUDED.notes, updated_at = now();
