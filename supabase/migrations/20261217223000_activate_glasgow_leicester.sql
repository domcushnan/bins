-- Glasgow and Leicester adapters tested end to end (addresses and
-- collections) from Vercel's network on 2026-12-17. Glasgow no longer needs a
-- headless browser; Leicester's Biffa service answers normally.
UPDATE bin_councils
SET active = true, scrape_status = 'live', adapter_type = 'custom', notes = NULL
WHERE gss_code IN (
  'S12000049', -- Glasgow City
  'E06000016'  -- Leicester
);
