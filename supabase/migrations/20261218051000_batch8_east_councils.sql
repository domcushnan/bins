-- Batch 8 (East): own adapters. Live ones verified from Vercel's network.
INSERT INTO bin_councils (gss_code, name, country, adapter_type, base_url, active, scrape_status, notes) VALUES
  ('E07000146', 'Borough Council of King''s Lynn and West Norfolk', 'england', 'custom', 'https://www.west-norfolk.gov.uk', true, 'live', NULL),
  ('E07000241', 'Welwyn Hatfield Borough Council', 'england', 'custom', 'https://www.welhat.gov.uk', true, 'live', NULL),
  ('E07000107', 'Dartford Borough Council', 'england', 'custom', 'https://windmz.dartford.gov.uk', false, 'error', 'Works from a home connection but the council site does not answer Vercel; inactive, no workaround.'),
  ('E07000243', 'Stevenage Borough Council', 'england', 'custom', 'https://stevenage-self.achieveservice.com', true, 'live', NULL),
  ('E07000149', 'South Norfolk Council', 'england', 'custom', 'https://area.southnorfolkandbroadland.gov.uk', true, 'live', NULL),
  ('E07000144', 'Broadland District Council', 'england', 'custom', 'https://area.southnorfolkandbroadland.gov.uk', true, 'live', NULL)
ON CONFLICT (gss_code) DO UPDATE SET
  name = EXCLUDED.name, adapter_type = EXCLUDED.adapter_type, base_url = EXCLUDED.base_url,
  active = EXCLUDED.active, scrape_status = EXCLUDED.scrape_status, notes = EXCLUDED.notes, updated_at = now();
