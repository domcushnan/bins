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
Powys opens a temporary Chrome window at each step. Let it finish.
A 403, challenge or unmatched property is a failed lookup. Cloud operation
and republication require separate verification. Never expose this dev server.

The address flow understands legacy empty-ID prompts, exact property choices
and postcode-wide schedules. St Helens and Redcar refinements use
`{postcode, detail}` on the address route and skip postcode-only cache entries.
Only submit a resident-provided UPRN where the adapter asks for one.

### Council handoffs

The address response includes the council code and `next_step`. When a connection is unavailable the website offers the local service page or council home page. A link does not imply in-app coverage. Review `src/lib/bins/council-pages.json` when councils change providers. Keep links public and free of property identifiers, query strings and session data.

Links compiled from council sites and the [Local authority services directory](https://www.data.gov.uk/dataset/local-authority-services). Contains public sector information licensed under the [Open Government Licence v3.0](https://www.nationalarchives.gov.uk/doc/open-government-licence/version/3/).
