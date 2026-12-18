-- Batch 7 (South East): own adapters. Live ones verified from Vercel's network.
INSERT INTO bin_councils (gss_code, name, country, adapter_type, base_url, active, scrape_status, notes) VALUES
  ('E07000105', 'Ashford Borough Council', 'england', 'custom', 'https://secure.ashford.gov.uk', true, 'live', NULL),
  ('E07000111', 'Sevenoaks District Council', 'england', 'custom', 'https://sevenoaks-dc-host01.oncreate.app', true, 'live', NULL),
  ('E07000116', 'Tunbridge Wells Borough Council', 'england', 'custom', 'https://mytwbc.tunbridgewells.gov.uk', true, 'live', NULL),
  ('E07000179', 'South Oxfordshire District Council', 'england', 'planned', 'https://eform.southoxon.gov.uk', false, 'planned', 'Ebase form behind a gateway that filters by user agent; not built.'),
  ('E07000180', 'Vale of White Horse District Council', 'england', 'planned', 'https://eform.whitehorsedc.gov.uk', false, 'planned', 'Ebase form behind a gateway that filters by user agent; not built.'),
  ('E07000181', 'West Oxfordshire District Council', 'england', 'planned', 'https://community.westoxon.gov.uk', false, 'planned', 'Lookup is a Salesforce Experience Cloud enquiry form that needs a browser; no adapter yet.')
ON CONFLICT (gss_code) DO UPDATE SET
  name = EXCLUDED.name, adapter_type = EXCLUDED.adapter_type, base_url = EXCLUDED.base_url,
  active = EXCLUDED.active, scrape_status = EXCLUDED.scrape_status, notes = EXCLUDED.notes, updated_at = now();
