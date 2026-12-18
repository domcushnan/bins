-- Rows for adapters that no longer need a browser. Verified from Vercel's network.
INSERT INTO bin_councils (gss_code, name, country, adapter_type, base_url, active, scrape_status, notes) VALUES
  ('E07000037', 'High Peak Borough Council', 'england', 'custom', 'https://bins.highpeak.gov.uk', true, 'live', NULL),
  ('E07000198', 'Staffordshire Moorlands District Council', 'england', 'custom', 'https://bins.staffsmoorlands.gov.uk', true, 'live', NULL),
  ('E07000200', 'Babergh District Council', 'england', 'custom', 'https://babergh.gov.uk', true, 'live', 'Next date per bin only.'),
  ('E07000203', 'Mid Suffolk District Council', 'england', 'custom', 'https://www.midsuffolk.gov.uk', true, 'live', 'Next date per bin only.'),
  ('E07000079', 'Cotswold District Council', 'england', 'playwright', 'https://community.cotswold.gov.uk', false, 'planned', 'Browser-driven enquiry flow that very likely saves a record at the council; untested from Vercel. Left off.'),
  ('E07000080', 'Forest of Dean District Council', 'england', 'playwright', 'https://community.fdean.gov.uk', false, 'planned', 'Browser-driven enquiry flow that very likely saves a record at the council; untested from Vercel. Left off.')
ON CONFLICT (gss_code) DO UPDATE SET
  name = EXCLUDED.name, adapter_type = EXCLUDED.adapter_type, base_url = EXCLUDED.base_url,
  active = EXCLUDED.active, scrape_status = EXCLUDED.scrape_status, notes = EXCLUDED.notes, updated_at = now();
