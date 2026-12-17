import { NextRequest, NextResponse } from 'next/server';
import { PDF_SOURCES, WEB_SCHEDULE_SOURCES } from '@/lib/bins/pdf-sources';
import { ingestPdf } from '@/lib/bins/pdf-ingestor';
import { ingestWebSchedule } from '@/lib/bins/web-schedule-ingestor';
import { isAuthorizedCronRequest, withCronTracking } from '@/lib/bins/cron';

export const maxDuration = 300;

/**
 * GET /api/cron/bins-pdf-refresh
 *
 * Refreshes bin_pdf_schedules from PDF and web-page sources.
 * vercel.json cron: "0 6 1 4 *" (1 April each year at 06:00 UTC).
 *
 * Requires: Authorization: Bearer <CRON_SECRET>
 */
export async function GET(req: NextRequest) {
  if (!isAuthorizedCronRequest(req)) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  return withCronTracking('bins-pdf-refresh', () => runBinsPdfRefresh());
}

async function runBinsPdfRefresh(): Promise<Response> {
  const results: Array<Record<string, unknown>> = [];

  // Ingest PDFs (Causeway Coast and Glens)
  for (const source of PDF_SOURCES) {
    try {
      const result = await ingestPdf(source);
      results.push({ type: 'pdf', ...source, ...result, ok: true });
    } catch (err) {
      console.error(`[bins-pdf-refresh] PDF error for ${source.area}:`, err);
      results.push({ type: 'pdf', ...source, ok: false, error: String(err) });
    }
  }

  // Ingest web schedule pages (Na h-Eileanan Siar)
  for (const page of WEB_SCHEDULE_SOURCES) {
    try {
      const result = await ingestWebSchedule(page);
      results.push({
        type: 'web',
        gssCode: page.gssCode,
        area: page.area,
        binType: page.binType,
        ...result,
        ok: true,
      });
    } catch (err) {
      console.error(`[bins-pdf-refresh] Web error for ${page.area}/${page.binType}:`, err);
      results.push({
        type: 'web',
        gssCode: page.gssCode,
        area: page.area,
        binType: page.binType,
        ok: false,
        error: String(err),
      });
    }
  }

  const totalInserted = results.reduce(
    (sum, r) => sum + ((r.inserted as number) ?? 0),
    0,
  );
  const failures = results.filter(r => !r.ok).length;

  return NextResponse.json({ results, totalInserted, failures });
}
