-- Turn on councils whose adapters were tested end to end (addresses and
-- collections) from Vercel's network on 2026-12-17. Their old notes said the
-- sites blocked server-side requests; that no longer holds.
UPDATE bin_councils
SET active = true, scrape_status = 'live', notes = NULL
WHERE gss_code IN (
  'E09000007', -- Camden
  'E09000011', -- Greenwich
  'E09000013', -- Hammersmith and Fulham
  'E09000017'  -- Hillingdon
);
