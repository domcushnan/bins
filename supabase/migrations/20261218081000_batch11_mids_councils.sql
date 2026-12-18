-- Batch 11 (Midlands). Live ones verified from Vercel's network.
INSERT INTO bin_councils (gss_code, name, country, adapter_type, base_url, active, scrape_status, notes) VALUES
  ('E07000192', 'Cannock Chase District Council', 'england', 'custom', 'https://ccdc.opendata.onl', true, 'live', NULL),
  ('E07000135', 'Oadby and Wigston Borough Council', 'england', 'custom', 'https://my.oadby-wigston.gov.uk', false, 'error', 'Works from a home connection but the council site started returning 403 to Vercel after a few lookups; inactive, no workaround.'),
  ('E07000131', 'Harborough District Council', 'england', 'planned', 'https://harborough.fccenvironment.co.uk', false, 'error', 'Lookup host filters by user agent; no adapter.'),
  ('E07000033', 'Bolsover District Council', 'england', 'planned', 'https://selfservice.bolsover.gov.uk', false, 'planned', 'Lookup gives a round code and week pattern, not dates; bank holiday weeks differ. No adapter.')
ON CONFLICT (gss_code) DO UPDATE SET
  name = EXCLUDED.name, adapter_type = EXCLUDED.adapter_type, base_url = EXCLUDED.base_url,
  active = EXCLUDED.active, scrape_status = EXCLUDED.scrape_status, notes = EXCLUDED.notes, updated_at = now();
