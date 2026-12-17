-- Shropshire: own adapter; approved by Dom on 17 Dec 2026 to send the same
-- x-recaptcha-token header the council's own page sends. Verified from Vercel.
INSERT INTO bin_councils (gss_code, name, country, adapter_type, base_url, active, scrape_status, notes) VALUES
  ('E06000051', 'Shropshire Council', 'england', 'custom', 'https://bins.shropshire.gov.uk', true, 'live', NULL)
ON CONFLICT (gss_code) DO UPDATE SET
  name = EXCLUDED.name, adapter_type = EXCLUDED.adapter_type, base_url = EXCLUDED.base_url,
  active = EXCLUDED.active, scrape_status = EXCLUDED.scrape_status, notes = EXCLUDED.notes, updated_at = now();
