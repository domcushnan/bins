// Nightly refresh of stale bin_cache rows. Logic in src/lib/bins/refresh.ts.
// Schedule: 03:00 UTC daily (vercel.json).

import { NextRequest, NextResponse } from 'next/server';
import { isAuthorizedCronRequest, withCronTracking } from '@/lib/bins/cron';
import { consoleLogger } from '@/lib/bins/run';
import { runBinsRefresh } from '@/lib/bins/refresh';

export const maxDuration = 60;
const DEADLINE_MS = 55_000;

export async function GET(req: NextRequest) {
  if (!isAuthorizedCronRequest(req)) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
  return withCronTracking('bins-refresh', async () => {
    const startedAt = Date.now();
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), DEADLINE_MS);
    try {
      const summary = await runBinsRefresh({
        now: new Date(),
        signal: controller.signal,
        logger: consoleLogger('bins-refresh'),
        dryRun: false,
      });
      return NextResponse.json(
        { ...summary, duration_ms: Date.now() - startedAt },
        { status: summary.ok ? 200 : 500 },
      );
    } finally {
      clearTimeout(timer);
    }
  });
}
