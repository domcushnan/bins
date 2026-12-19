# UK bin collection days

Enter a postcode, pick an address, and see when each bin goes out. Behind
that page are per-council adapters for 169 UK councils across England,
Scotland, Wales and Northern Ireland, a cached schedule API, and a few
scheduled jobs that keep the cache fresh and flag councils whose websites
have changed.

Built with Next.js, Supabase and TypeScript. Deploys to Vercel.

**Demo:** [bins.domcushnan.com](https://bins.domcushnan.com)

## How it works

1. `/api/bins/addresses` resolves a postcode to its council with
   [postcodes.io](https://postcodes.io), then asks that council's adapter
   for the addresses at the postcode.
2. `/api/bins/schedule` returns the collections for one address (UPRN).
   Results are cached in `bin_cache`; freshness is checked on every read, and
   collections roll over at 07:00 London time.
3. Adapters live in `src/lib/bins/adapters/`, one file per council, mostly
   built from shared factories in `src/lib/bins/factories/` (JSON APIs, HTML
   scrapes, multi-step session flows, iCal, ArcGIS, Firmstep, Whitespace and
   others). `src/lib/bins/registry.ts` maps each council's GSS code to its
   adapter.
4. A handful of councils only publish PDFs or schedule pages; those are
   parsed once a year with Claude into `bin_pdf_schedules`.

## Scheduled jobs (`vercel.json`)

| Route | When (UTC) | What |
|---|---|---|
| `/api/cron/bins-refresh` | daily 03:00 | Refreshes up to 20 expiring cache rows, oldest first. An empty result never overwrites a good cache. |
| `/api/cron/bins-health-probe` | daily 03:30 | Runs every council with a probe postcode end to end and records health. Three consecutive failures mark a council `error`. |
| `/api/cron/bins-alert-stuck` | daily 08:00 | Digest of councils stuck for 7+ days, optionally posted to a webhook. |
| `/api/cron/bins-health-check` | 15th, 05:00 | Monthly sample probe and PDF freshness check. |
| `/api/cron/bins-pdf-refresh` | 1 April, 06:00 | Annual re-ingest of PDF and web-page schedules. |

All cron routes require `Authorization: Bearer $CRON_SECRET` and refuse every
request if `CRON_SECRET` is unset.

## Setup

```sh
npm install
cp .env.example .env.local   # fill in at least the Supabase values
npm run dev                  # http://localhost:3000
```

Database: create a Supabase project and run the files in
`supabase/migrations/` in order (`supabase db push` or the SQL editor). They
create the four `bin_*` tables with row-level security on and no public
policies, so only the server's service key can read or write them, and seed
one row per supported council.

Checks:

```sh
npm run typecheck
npm test
npm run lint
npm run build
```

## Configuration

Every environment variable is listed with a comment in `.env.example`.
Notes on the less obvious ones:

- **Council keys.** A few councils' public APIs need the key their own
  website sends (Havering, Leeds, Hackney, East Riding, Vale of Glamorgan,
  Slough). These are not committed. Until a key is set, only that council
  reports "not configured"; everything else works.
- **Council proxy.** Caerphilly, Antrim and Newtownabbey, and Pembrokeshire
  can block cloud IP ranges. If you run a small fetch proxy (for example a
  Supabase Edge Function that forwards the request), set
  `BINS_PROXY_BASE_URL` and `BINS_PROXY_KEY`; the adapters call
  `<base>/council-proxy` and `<base>/pembrokeshire-proxy`. Without it they
  fetch directly. The proxy source is not part of this repo.
- **Probe postcodes.** The health probe needs one real postcode per council.
  None are committed. Copy `probe-postcodes.example.json` to
  `probe-postcodes.json` (gitignored) and fill in postcodes, or pass the same
  JSON in `BINS_PROBE_POSTCODES`. Councils without one are skipped, not
  counted as failures.
- **Accounts (optional).** Sign-in by emailed link, one saved address and a
  private calendar feed (`/api/calendar/<token>.ics`). Off unless
  `BINS_ACCOUNTS_ENABLED=true` and `BINS_AUTH_SECRET` are set. Sign-in is
  handled by the app itself (tables in
  `supabase/migrations/20261217160000_bin_accounts.sql`), not Supabase Auth.
  Emails go through Resend (`BINS_RESEND_API_KEY`, `BINS_EMAIL_FROM`); in
  local dev without them the sign-in link is printed to the console.
- **Public protocol constants.** Some adapters contain values that are part
  of a council portal's public protocol rather than credentials, such as
  form and lookup IDs (Firmstep, Bracknell Forest) and the fixed AES key/IV
  that iTouchVision portals use to wrap requests in the browser
  (`adapters/_itouchvision.ts`).

## Being a polite scraper

These adapters call councils' public websites and APIs, the same requests
their own pages make. Keep traffic low: the cache, the 20-row nightly
refresh cap and the batched probe exist for that reason. If a council asks
you to stop, stop. Council sites change often; when one breaks, the probe
and alert jobs will show it, and the fix is usually in that council's
adapter file.

## Licence

MIT. See `LICENSE`.

### Local council lookup on a Mac

With Node 24, Chrome and dependencies installed, run
`BINS_LOCAL_LOOKUP=1 npm run dev -- --hostname 127.0.0.1 --port 3188`.
Use http://127.0.0.1:3188 and submit a postcode, for example SA9 1HW.
The development switch uses postcodes.io and registered adapters without the
Supabase active flags, address cache, schedule cache or health writes on
the two lookup routes. Use a clean checkout without database credentials.
Accounts and other routes still require their own configuration. Some
adapters have extra dependencies and some councils are unavailable.
In local mode, Powys opens a temporary Chrome window at each step. Let it finish. The [hosted Powys map](POWYS_MAP.md) uses OS Open UPRN points and the public UK Bin Day schedule API after a resident selects a location.
A 403, challenge or unmatched property is a failed lookup. Cloud operation
and republication require separate verification. Never expose this dev server.

The address flow understands legacy empty-ID prompts, exact property choices
and postcode-wide schedules. Edinburgh and Redcar refinements use
`{postcode, detail}` on the address route and skip postcode-only cache entries.
Only submit a resident-provided UPRN where the adapter asks for one.

### Council handoffs

The address response includes the council code and `next_step`. When a connection is unavailable the website offers the local service page or council home page. A link does not imply in-app coverage. Review `src/lib/bins/council-pages.json` when councils change providers. Keep links public and free of property identifiers, query strings and session data.

Links compiled from council sites and the [Local authority services directory](https://www.data.gov.uk/dataset/local-authority-services). Contains public sector information licensed under the [Open Government Licence v3.0](https://www.nationalarchives.gov.uk/doc/open-government-licence/version/3/).

## Serve verified dates without a council lookup per visitor

The default site uses an address cache, a schedule cache and a nightly Vercel refresh (up to 20 rows). A miss can still call an upstream service. The optional stored-only path separates visitor reads from council checks. It is off by default. The current worker covers one explicitly selected property per working directory, using Powys, Southampton, South Tyneside, Tonbridge and Malling, Wigan, North Somerset, East Staffordshire, South Gloucestershire, Shropshire, Wolverhampton, Newry Mourne and Down, Blackburn with Darwen, Blackpool, Rother or North Kesteven. Never use the worker to enumerate properties. A broader feed requires authority to retrieve and redistribute the source material.

### Local household pilot

Use Node 24, Chrome and a logged-in desktop on macOS. Run from this checkout after npm ci. Set BINS_STORE_DIR to an absolute private directory outside the checkout. The default for the worker is ~/.bins-private. Choose the address on the printed list. Southampton rechecks the chosen address against the council list before following its calendar link.

```sh
export BINS_STORE_DIR="$HOME/.bins-private"
npm run household -- select "YOUR POSTCODE"
npm run household -- refresh
```

Newry, Mourne and Down supports a private selection via the council postcode picker. A refresh requires the same unique address label and a known PDF with a matching SHA-256 digest. Unknown, revised or expired calendars require review and leave the previous snapshot in place. Only the seven reviewed printed references are supported. This worker cannot publish these files or add new calendars automatically.

Blackburn with Darwen supports one private selection. On refresh the worker checks the postcode list again and requires an exact match on both reference and label before reading the council calendar. If the property has changed, select it again. The snapshot includes individually dated entries only. Same-day food advice is separate. Publishing these files is disabled. Use a separate BINS_STORE_DIR if you already have another selection or scheduled job. Check reuse and automated access permission before scheduling.

The household worker supports private checks only for Blackpool, Rother and North Kesteven. Each refresh checks the selected reference and address against the council picker. New addresses, missing matches and renamed properties require a new selection. The publish command stays disabled for these areas, even with an approval environment variable. Keep snapshots outside the checkout and avoid storing them in shared folders.

Refresh rechecks the selected property only. The worker compares upcoming events by date, stream, colour, frequency and notes, excluding elapsed visits. Added and removed entries include the rolling end of the calendar as well as corrections. A checked timestamp advances on success. The changed timestamp advances when the future series or label changes. A failed, empty or invalid response leaves the previous file intact. The worker uses a lock and an atomic rename. After a hard crash, remove worker.lock only once you know no worker remains.

Open **Open saved bin dates** on the main page and select the resulting .bins.json file. The browser reads it locally and does not save it to the account. Reopen the file for subsequent updates. Alternatively start the local app in stored-only mode to reread the file automatically on each lookup.

```sh
BINS_LOCAL_LOOKUP=1 BINS_STORED_ONLY=W06000023 npm run dev -- --hostname 127.0.0.1 --port 3188
```

The stored mode uses postcodes.io for council routing. Both address and date requests for listed councils read the store only. A missing property returns no result. Dates older than a day carry a warning and copies over 14 days old are withheld. Keep the directory private. It contains address details and property IDs.

### Daily refresh on a Mac

Generate a launch agent only for a property you intend to follow. It runs the selected local check at 07:15 local time in your logged-in desktop session. It never publishes. Check the private log files after the first run. Moving the checkout, store or Node executable requires regenerating the job. macOS privacy controls may prevent background access to Documents.

```sh
job=$(python3 scripts/household-agent.py)
plutil -lint "$job"
mkdir -p "$HOME/Library/LaunchAgents"
install -m 600 "$job" "$HOME/Library/LaunchAgents/com.domcushnan.bins.household.plist"
launchctl bootstrap "gui/$(id -u)" "$HOME/Library/LaunchAgents/com.domcushnan.bins.household.plist"
```

To stop, run `launchctl bootout "gui/$(id -u)/com.domcushnan.bins.household"` and remove that plist from ~/Library/LaunchAgents. A VM timer can run the refresh command in a logged-in Chrome environment where the source permits it. A VM may get a different result from a home connection.

### Optional hosted storage

For approved data only, the separate [SQL](sql/verified-snapshots.sql) creates an RLS-protected table. It is outside automated migrations. The publisher needs a trusted server environment with BINS_SUPABASE_URL and BINS_SUPABASE_SERVICE_KEY and an explicit BINS_APPROVED_PUBLISH equal to the selected council code. Run `npm run household -- publish` only after a successful refresh. This replaces one complete postcode snapshot from one authoritative writer. Never combine independent writers for the same postcode. No credentials belong in a plist, repository, logs or browser. For larger datasets prefer a restricted ingestion service and a bulk dataset of property assignments, shared calendars and exceptions.

Verify the stored records before setting BINS_STORED_ONLY on the hosted app. This comma-separated list replaces the normal adapter for the entire council, including cache misses. Enabling it on a partial dataset would hide properties outside the feed. Leave it unset for a single-property pilot. The browser file reader needs no database setup.

### Saved postcode pilot

To serve only specific saved postcodes from disk, set BINS_STORE_DIR and BINS_STORED_POSTCODES in .env.development.local. Use comma-separated council/postcode pairs such as W06000023/LD15AA. Start with BINS_LOCAL_LOOKUP=1 on loopback. Other postcodes follow their usual lookup path. A missing saved file for a configured postcode never triggers a council request.

For a single Powys postcode with up to ten previously selected properties, use `npm run household -- refresh-saved` or generate the job above with `python3 scripts/household-agent.py --saved`. It rechecks only saved choices at least 20 hours old, with a ten-second gap between properties. Each success is saved separately. A failure stops the run, retaining the previous dates. The job uses installed Chrome in headless mode. Check refresh.log and refresh-errors.log in the private directory. This pilot cannot discover new properties or detect new council-wide rounds.

### Coverage and local government changes

The status page separates dated browser evidence from the latest automated checks. To update the browser summary, run `python3 scripts/import-coverage.py /path/to/RESULTS.csv YYYY-MM-DD` after reviewing the audit. Only area codes, names, result categories and the audit date are included. Keep the detailed evidence private. [Surrey routing and attribution](SURREY.md) covers the 1 April 2027 council transition.

### Optional saved calendars

Disabled by default. [WhenIsBins](https://whenisbins.com/v1/guide) requires a token for regular use and prior contact for commercial use. Confirm the proposed deployment and data reuse under the [provider terms](https://whenisbins.com/termsandconditions) before enabling it. The server-only secret is WHENISBINS_TOKEN. NEXT_PUBLIC_BINS_SCHEDULE_COUNCILS is a comma-separated allowlist of approved GSS codes without spaces, set at build and runtime. No fallback to anonymous requests. Stored-only authorities and postcode pairs remain excluded on the server.

The resident explicitly shares the postcode, then selects a council candidate or supplies the requested street and property. The second step can create a saved lookup with the provider. The route supports property_id and street_and_property only. For an offered property token it reads an existing calendar before submitting a job. Only an explicit no_schedule on that read allows creation. A street search has no known token and uses the provider lookup flow. Short-lived encrypted receipts bind the offered choice and any subsequent job to the postcode and council. The same receipt preserves the idempotency key for a retry within 15 minutes. Status checks wait at least five seconds, respect Retry-After and stop automatically after two minutes. Rate limits are per process. No background job or new database table is required.

Only exact household results are displayed. The page preserves source links, evidence level, subscription warnings and confidence labels. No inferred visits, account saving, calendar exports or reminders are generated from this source. The route returns private, non-cacheable responses. No real provider lookup jobs are created by the unit tests. Validate against consenting households and council evidence before claiming live coverage.


### Checking the nine stored Rother examples

The separate local Chrome checker compares the nine existing examples with [Find My Nearest](https://www.rother.gov.uk/whenismybinday) © Rother District Council. See [reuse terms](https://www.rother.gov.uk/privacy-copyright-and-legal/). It has no address input, upload or publish command. It does not read private household snapshots.

Use Python 3.9+ in a virtual environment with Playwright installed and local Chrome available.

```sh
python -B -m unittest discover -s scripts -p test_rother_check.py
python -B scripts/rother_check.py
```

The manual check uses one postcode search and one offered selection per home. It waits at least 5 seconds between homes and stops on failed form requests, a mismatched address or unexpected dates. It requires all three domestic services within 42 days. Dates with omitted years must match a unique weekday and day in that window. No new visits are generated. Exit 0 means unchanged, 1 means dates differ and 2 means incomplete. Logs contain postcodes and dated services. No automatic job is installed. Review access permission before scheduling or extending checks.

Add `--due` to check only homes with missing visits or a first date before today in London. This reduces traffic but can miss changes announced before collection day. When nothing is due it skips Chrome and writes no file.

An optional new output filename outside the checkout saves a candidate for review only after all selected checks succeed. It preserves the other examples unchanged. Keep it private. Matching digests are pseudonymous. Verify any differences against the original service before updating rother-checked.json, run the tests and recheck the nine production selections after release. The status page uses the latest of the nine earliest visits as the last date with a complete example.
