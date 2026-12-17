-- Southwark and Lewisham adapters rewritten; verified from Vercel's network.
UPDATE bin_councils
SET active = true, scrape_status = 'live', adapter_type = 'custom', notes = NULL
WHERE gss_code IN ('E09000028', 'E09000023');
