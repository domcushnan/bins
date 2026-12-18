-- Batch 13 recheck of switched-off rows. Live ones verified from Vercel's network.
INSERT INTO bin_councils (gss_code, name, country, adapter_type, base_url, active, scrape_status, notes) VALUES
  ('E09000004', 'London Borough of Bexley', 'england', 'custom', 'https://waste.bexley.gov.uk/waste', true, 'live', 'WasteWorks pages over plain HTTP.'),
  ('E09000006', 'London Borough of Bromley', 'england', 'custom', 'https://recyclingservices.bromley.gov.uk/waste', true, 'live', 'WasteWorks pages over plain HTTP.'),
  ('E06000004', 'Stockton-on-Tees Borough Council', 'england', 'custom', 'https://www.stockton.gov.uk/bin-collection-days', false, 'error', 'Cloudflare challenge on the council site, which hosts the lookup; AchieveService site unavailable. No workaround.'),
  ('S12000041', 'Angus Council', 'scotland', 'custom', 'https://myangus.angus.gov.uk', true, 'live', 'AchieveForms lookups; next date per bin only.'),
  ('S12000026', 'Scottish Borders Council', 'scotland', 'bartec', 'https://scotborders-live-portal.bartecmunicipal.com/Embeddable/CollectionCalendar', true, 'live', 'Bartec calendar page; dates read from the page data.')
ON CONFLICT (gss_code) DO UPDATE SET
  name = EXCLUDED.name, adapter_type = EXCLUDED.adapter_type, base_url = EXCLUDED.base_url,
  active = EXCLUDED.active, scrape_status = EXCLUDED.scrape_status, notes = EXCLUDED.notes, updated_at = now();
