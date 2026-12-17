-- Salford adapter tested end to end (addresses and collections) from Vercel's
-- network on 2026-12-17. The old note said its endpoints were blocked; they
-- now answer normally. Oldham is already active.
UPDATE bin_councils
SET active = true, scrape_status = 'live', notes = NULL
WHERE gss_code = 'E08000006'; -- Salford
