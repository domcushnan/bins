-- Batch 13 (Essex, Warwickshire, Rutland, London, Lancashire, Cheshire). Live ones verified from Vercel's network.
INSERT INTO bin_councils (gss_code, name, country, adapter_type, base_url, active, scrape_status, notes) VALUES
  ('E06000033', 'Southend-on-Sea City Council', 'england', 'custom', 'https://apps.cloud9technologies.com/southend', true, 'live', 'Next date per bin only.'),
  ('E07000218', 'North Warwickshire Borough Council', 'england', 'custom', 'https://nwarks-ss.achieveservice.com', true, 'live', NULL),
  ('E07000068', 'Brentwood Borough Council', 'england', 'planned', 'https://www.brentwood.gov.uk', false, 'planned', 'Map gives a usual weekday and a route PDF only; no dated lookup.'),
  ('E06000017', 'Rutland County Council', 'england', 'planned', 'https://www.rutland.gov.uk', false, 'planned', 'Collection days need a MyAccount sign-in; otherwise blank PDF calendars.'),
  ('E09000001', 'City of London Corporation', 'england', 'planned', 'https://www.cityoflondon.gov.uk', false, 'planned', 'No address lookup; fixed schedules by property type.'),
  ('E07000119', 'Fylde Borough Council', 'england', 'planned', 'https://waste.fylde.gov.uk', false, 'planned', 'Waste portal needs an account and registered property; no anonymous lookup.'),
  ('E07000122', 'Pendle Borough Council', 'england', 'planned', 'https://www.pendle.gov.uk/binday', false, 'planned', 'Map gives weekday and frequency pattern only, not published dates.'),
  ('E07000125', 'Rossendale Borough Council', 'england', 'planned', 'https://www.rossendale.gov.uk', false, 'planned', 'Directory search links to zone PDF calendars only.'),
  ('E06000006', 'Halton Borough Council', 'england', 'planned', 'https://webapp.halton.gov.uk/PublicWebForms/WasteServiceSearchv1.aspx', false, 'error', 'Search form is behind a reCAPTCHA; no workaround.')
ON CONFLICT (gss_code) DO UPDATE SET
  name = EXCLUDED.name, adapter_type = EXCLUDED.adapter_type, base_url = EXCLUDED.base_url,
  active = EXCLUDED.active, scrape_status = EXCLUDED.scrape_status, notes = EXCLUDED.notes, updated_at = now();
