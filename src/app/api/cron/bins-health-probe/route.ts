/**
 * Daily bins health probe.
 *
 * Iterates every council with a registered test postcode and runs the
 * adapter end-to-end (lookupAddresses + getCollections). Writes results
 * back via the existing recordAdapterSuccess / recordAdapterFailure
 * helpers, which after ERROR_THRESHOLD consecutive failures flip
 * scrape_status to 'error' on bin_councils.
 *
 * Budget: 400 s overall. Per-adapter timeout: 12 s × 2 (lookup +
 * collections). Adapters run in batches of 6 in parallel; if the total
 * budget runs out, the remaining adapters get skipped (logged as
 * `skipped_budget`) and roll over to the next day's run.
 *
 * Schedule: 03:30 UTC daily (vercel.json), off-peak so council servers
 * aren't hit during their own commuter rush hour. Sequenced after
 * bins-refresh (03:00) so the status page reads consistent
 * state during the day.
 */

import { NextRequest, NextResponse } from 'next/server';
import { loadTestPostcodes, probeCoverage } from '@/lib/bins/health/test-postcodes';
import { probeAdapter, type ProbeReport } from '@/lib/bins/health/probe';
import { isAuthorizedCronRequest, withCronTracking } from '@/lib/bins/cron';

export const maxDuration = 500;
const BATCH_SIZE = 6;
const TOTAL_BUDGET_MS = 400_000;

function isCronAuthorised(req: NextRequest): boolean {
  return isAuthorizedCronRequest(req);
}

interface ProbeSummary {
  attempted: number;
  ok: number;
  addresses_only: number;
  no_addresses: number;
  timeouts: number;
  errors: number;
  skipped_budget: number;
  duration_ms: number;
  total_coverage: number;
  reports: ProbeReport[];
}

async function runHealthProbe(): Promise<ProbeSummary> {
  const started = Date.now();
  const testPostcodes = loadTestPostcodes();
  const gssCodes = Object.keys(testPostcodes);

  const reports: ProbeReport[] = [];
  const summary: ProbeSummary = {
    attempted: 0,
    ok: 0,
    addresses_only: 0,
    no_addresses: 0,
    timeouts: 0,
    errors: 0,
    skipped_budget: 0,
    duration_ms: 0,
    total_coverage: probeCoverage(),
    reports,
  };

  for (let i = 0; i < gssCodes.length; i += BATCH_SIZE) {
    const elapsed = Date.now() - started;
    if (elapsed > TOTAL_BUDGET_MS) {
      // Out of budget — record skipped so we can see them on the dashboard.
      for (const gss of gssCodes.slice(i)) {
        summary.skipped_budget += 1;
        reports.push({
          gss_code: gss,
          postcode: testPostcodes[gss]?.postcode ?? null,
          outcome: { kind: 'error', failedAt: 'health', error: 'skipped_budget', durationMs: 0 },
        });
      }
      break;
    }

    const batch = gssCodes.slice(i, i + BATCH_SIZE);
    const batchReports = await Promise.all(batch.map(gss => probeAdapter(gss)));
    reports.push(...batchReports);

    for (const r of batchReports) {
      summary.attempted += 1;
      switch (r.outcome.kind) {
        case 'ok':              summary.ok += 1; break;
        case 'addresses_only':  summary.addresses_only += 1; break;
        case 'no_addresses':    summary.no_addresses += 1; break;
        case 'timeout':         summary.timeouts += 1; break;
        case 'error':           summary.errors += 1; break;
        // no_postcode / no_adapter shouldn't happen here (we iterate
        // the probe-postcode list) — count under attempted but no bucket.
      }
    }
  }

  summary.duration_ms = Date.now() - started;
  return summary;
}

async function handle(req: NextRequest): Promise<Response> {
  if (!isCronAuthorised(req)) {
    return NextResponse.json({ error: 'unauthorised' }, { status: 401 });
  }

  return withCronTracking('bins-health-probe', async () => {
    const result = await runHealthProbe();
    console.log(
      `[bins-health-probe] attempted=${result.attempted} ok=${result.ok} ` +
      `addresses_only=${result.addresses_only} no_addresses=${result.no_addresses} ` +
      `timeouts=${result.timeouts} errors=${result.errors} ` +
      `skipped_budget=${result.skipped_budget} duration_ms=${result.duration_ms}`,
    );
    return NextResponse.json(result);
  });
}

export async function GET(req: NextRequest): Promise<Response> {
  return handle(req);
}

export async function POST(req: NextRequest): Promise<Response> {
  return handle(req);
}
