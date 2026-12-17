-- Batch 3 (Essex/Kent): own adapters. Live ones verified from Vercel's network.
INSERT INTO bin_councils (gss_code, name, country, adapter_type, base_url, active, scrape_status, notes) VALUES
  ('E07000066', 'Basildon Borough Council', 'england', 'custom', 'https://basildonportal.azurewebsites.net', true, 'live', NULL),
  ('E07000070', 'Chelmsford City Council', 'england', 'custom', 'https://www.chelmsford.gov.uk', true, 'live', NULL),
  ('E07000071', 'Colchester City Council', 'england', 'custom', 'https://www.colchester.gov.uk', true, 'live', NULL),
  ('E07000106', 'Canterbury City Council', 'england', 'planned', 'https://www.canterbury.gov.uk', false, 'error', 'Collection dates come only from an API that returns 403 to non-browser requests; no workaround.')
ON CONFLICT (gss_code) DO UPDATE SET
  name = EXCLUDED.name, adapter_type = EXCLUDED.adapter_type, base_url = EXCLUDED.base_url,
  active = EXCLUDED.active, scrape_status = EXCLUDED.scrape_status, notes = EXCLUDED.notes, updated_at = now();
