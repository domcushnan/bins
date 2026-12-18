-- Batch 9 (South): own adapter for Fareham; rows for councils with no workable lookup. Live ones verified from Vercel's network.
INSERT INTO bin_councils (gss_code, name, country, adapter_type, base_url, active, scrape_status, notes) VALUES
  ('E07000087', 'Fareham Borough Council', 'england', 'custom', 'https://www.fareham.gov.uk', true, 'live', 'Refuse, recycling and garden; food waste not included.'),
  ('E07000216', 'Waverley Borough Council', 'england', 'planned', 'https://wav-wrp.whitespacews.com', false, 'error', 'Only a Whitespace portal, which refuses Vercel; no adapter.'),
  ('E07000217', 'Woking Borough Council', 'england', 'planned', 'https://asjwsw-wrpwokingmunicipal-live.whitespacews.com', false, 'error', 'Only a Whitespace portal, which refuses Vercel; no adapter.'),
  ('E07000090', 'Havant Borough Council', 'england', 'planned', 'https://waste.havant.gov.uk', false, 'planned', 'Online calendar needs a login; otherwise PDF area calendars. No adapter.'),
  ('E07000098', 'Hertsmere Borough Council', 'england', 'planned', 'https://hertsmere-services.onmats.com', false, 'planned', 'Lookup gives weekday and calendar letter only; dates are in PDFs. No adapter.')
ON CONFLICT (gss_code) DO UPDATE SET
  name = EXCLUDED.name, adapter_type = EXCLUDED.adapter_type, base_url = EXCLUDED.base_url,
  active = EXCLUDED.active, scrape_status = EXCLUDED.scrape_status, notes = EXCLUDED.notes, updated_at = now();
