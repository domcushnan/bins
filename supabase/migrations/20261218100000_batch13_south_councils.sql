-- Batch 13 (Hampshire, Devon, Somerset, Scilly). Live ones verified from Vercel's network.
INSERT INTO bin_councils (gss_code, name, country, adapter_type, base_url, active, scrape_status, notes) VALUES
  ('E07000088', 'Gosport Borough Council', 'england', 'custom', 'https://www.gosport.gov.uk/refuserecyclingdays', false, 'error', 'Works from a home connection; from Vercel the council site answers 403. Inactive, no workaround.'),
  ('E06000027', 'Torbay Council', 'england', 'custom', 'https://selfservice-torbay.servicebuilder.co.uk', true, 'live', 'Schedule step submits the council form; swept at most once a day.'),
  ('E06000066', 'Somerset Council', 'england', 'custom', 'https://iweb.itouchvision.com', true, 'live', 'Next date per bin only.'),
  ('E06000053', 'Council of the Isles of Scilly', 'england', 'planned', 'https://www.scilly.gov.uk', false, 'planned', 'No address lookup; street-to-weekday table only.')
ON CONFLICT (gss_code) DO UPDATE SET
  name = EXCLUDED.name, adapter_type = EXCLUDED.adapter_type, base_url = EXCLUDED.base_url,
  active = EXCLUDED.active, scrape_status = EXCLUDED.scrape_status, notes = EXCLUDED.notes, updated_at = now();
