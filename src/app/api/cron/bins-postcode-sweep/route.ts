import { NextRequest, NextResponse } from 'next/server';
import { isAuthorizedCronRequest, withCronTracking } from '@/lib/bins/cron';
import { binsDb } from '@/lib/bins/db';
import { pickCouncils, sweepCouncil, type SweepRow } from '@/lib/bins/health/sweep';

export const maxDuration = 300;
const BATCH_SIZE = 6;
const COUNCILS_PER_RUN = 30;
const BUDGET_MS = 220_000;

async function handle(req: NextRequest): Promise<Response> {
  if (!isAuthorizedCronRequest(req)) {
    return NextResponse.json({ error: 'unauthorised' }, { status: 401 });
  }
  return withCronTracking('bins-postcode-sweep', async () => {
    const started = Date.now();
    const councils = await pickCouncils(COUNCILS_PER_RUN);
    const rows: SweepRow[] = [];
    let tested = 0;
    for (let i = 0; i < councils.length; i += BATCH_SIZE) {
      if (Date.now() - started > BUDGET_MS) break;
      const batch = councils.slice(i, i + BATCH_SIZE);
      const results = await Promise.all(batch.map((g) => sweepCouncil(g).catch(() => [] as SweepRow[])));
      for (const r of results) rows.push(...r);
      tested += batch.length;
    }
    if (rows.length) {
      const { error } = await binsDb.from('bin_probe_results').insert(rows);
      if (error) console.error('[bins-postcode-sweep] insert failed:', error.message);
    }
    const ok = rows.filter((r) => r.outcome === 'ok' || r.outcome === 'addresses_only').length;
    console.log(`[bins-postcode-sweep] councils=${tested} tries=${rows.length} working=${ok}`);
    return NextResponse.json({ councils: tested, tries: rows.length, working: ok });
  });
}

export const GET = handle;
export const POST = handle;
