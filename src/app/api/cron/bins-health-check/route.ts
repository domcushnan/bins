import { NextRequest, NextResponse } from 'next/server';
import { getAdapter } from '@/lib/bins/registry';
import { binsDb } from '@/lib/bins/db';
import { recordAdapterFailure, recordAdapterSuccess } from '@/lib/bins/adapter-health';
import { PDF_SOURCES } from '@/lib/bins/pdf-sources';
import { ingestPdf } from '@/lib/bins/pdf-ingestor';
import { getTestPostcode } from '@/lib/bins/health/test-postcodes';
import { isAuthorizedCronRequest, withCronTracking } from '@/lib/bins/cron';

export const maxDuration = 60;

// ── Sample councils to probe on every monthly run ────────────────────────────
// One council per major adapter type / country — enough to catch API breakage
// without hammering every live council.
// Postcodes come from the probe-postcode configuration (see
// src/lib/bins/health/test-postcodes.ts); councils without one are skipped.
const HEALTH_SAMPLES: Array<{ gssCode: string; label: string }> = [
  // Wales
  { gssCode: 'W06000015', label: 'Cardiff' },
  { gssCode: 'W06000009', label: 'Pembrokeshire (proxy)' },
  { gssCode: 'W06000018', label: 'Caerphilly (Recollect)' },
  // England
  { gssCode: 'E08000035', label: 'Leeds' },
  { gssCode: 'E08000003', label: 'Manchester (Verint)' },
  { gssCode: 'E09000003', label: 'Barnet' },
  { gssCode: 'E08000020', label: 'Gateshead (proxy)' },
  // Scotland — fetch-based
  { gssCode: 'S12000014', label: 'Falkirk (iCal)' },
  { gssCode: 'S12000010', label: 'East Lothian (multi-step)' },
  { gssCode: 'S12000020', label: 'Moray (route-ID)' },
  { gssCode: 'S12000021', label: 'North Ayrshire (ArcGIS)' },
  // Scotland — area/Jadu
  { gssCode: 'S12000036', label: 'Edinburgh (Jadu)' },
  { gssCode: 'S12000023', label: 'Orkney (area map)' },
  // Scotland — PDF/web ingestion
  { gssCode: 'S12000013', label: 'Na h-Eileanan Siar (PDF)' },
  // NI
  { gssCode: 'N09000003', label: 'Belfast (ASP.NET)' },
  { gssCode: 'N09000004', label: 'Causeway Coast (PDF)' },
];

interface SampleResult {
  gssCode: string;
  label: string;
  ok: boolean;
  addresses: number;
  collections: number;
  error?: string;
  durationMs: number;
}

async function probeSample(sample: typeof HEALTH_SAMPLES[number]): Promise<SampleResult> {
  const t0 = Date.now();
  const postcode = getTestPostcode(sample.gssCode)?.postcode;
  if (!postcode) {
    return { ...sample, ok: false, addresses: 0, collections: 0, error: 'No probe postcode configured', durationMs: 0 };
  }
  const adapter = getAdapter(sample.gssCode);
  if (!adapter) {
    return { ...sample, ok: false, addresses: 0, collections: 0, error: 'No adapter', durationMs: 0 };
  }

  try {
    const addresses = await adapter.lookupAddresses(postcode);
    if (addresses.length === 0) {
      return { ...sample, ok: false, addresses: 0, collections: 0, error: 'No addresses', durationMs: Date.now() - t0 };
    }

    const collections = await adapter.getCollections(addresses[0]);
    const futureDates = collections.filter(c => c.date >= new Date().toISOString().slice(0, 10));

    return {
      ...sample,
      ok: futureDates.length > 0,
      addresses: addresses.length,
      collections: futureDates.length,
      error: futureDates.length === 0 ? 'No future collections' : undefined,
      durationMs: Date.now() - t0,
    };
  } catch (err) {
    return { ...sample, ok: false, addresses: 0, collections: 0, error: String(err), durationMs: Date.now() - t0 };
  }
}

// ── PDF freshness check ───────────────────────────────────────────────────────
// HEAD each PDF source — if Last-Modified has advanced since our last ingest,
// re-ingest that source automatically.

async function checkPdfFreshness(): Promise<{ source: string; stale: boolean; reingested: boolean }[]> {
  const results = [];

  for (const source of PDF_SOURCES) {
    let stale = false;
    let reingested = false;

    try {
      const head = await fetch(source.url, { method: 'HEAD', headers: { 'User-Agent': 'Mozilla/5.0' } });
      const lastModified = head.headers.get('last-modified');
      if (!lastModified) {
        results.push({ source: source.area, stale: false, reingested: false });
        continue;
      }

      const remoteDate = new Date(lastModified);

      // Check when we last ingested this source
      const { data } = await binsDb
        .from('bin_pdf_schedules')
        .select('ingested_at')
        .eq('gss_code', source.gssCode)
        .eq('area', source.area)
        .order('ingested_at', { ascending: false })
        .limit(1)
        .maybeSingle();

      const lastIngest = data?.ingested_at ? new Date(data.ingested_at) : new Date(0);

      if (remoteDate > lastIngest) {
        stale = true;
        console.log(`[bins-health-check] PDF stale for ${source.area} — re-ingesting`);
        await ingestPdf(source);
        reingested = true;
      }
    } catch (err) {
      console.warn(`[bins-health-check] PDF freshness check failed for ${source.area}:`, String(err));
    }

    results.push({ source: source.area, stale, reingested });
  }

  return results;
}

// ── Route ─────────────────────────────────────────────────────────────────────

// GET /api/cron/bins-health-check
// Monthly probe of sample councils + PDF freshness check.
// Schedule: "0 5 15 * *" (15th of each month, 05:00 UTC)
export async function GET(req: NextRequest) {
  if (!isAuthorizedCronRequest(req)) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  return withCronTracking('bins-health-check', () => runBinsHealthCheck());
}

async function runBinsHealthCheck(): Promise<Response> {
  const now = new Date().toISOString();

  // Run all samples in parallel
  // Only councils with a configured probe postcode; the rest are skipped, not failed.
  const samples = HEALTH_SAMPLES.filter(sample => getTestPostcode(sample.gssCode));
  const sampleResults = await Promise.all(samples.map(probeSample));

  // Update bin_councils via the tolerant helper — single failures no longer
  // flip scrape_status to 'error'; only 3 consecutive misses do.
  await Promise.all(
    sampleResults.map(async r => {
      if (r.ok) {
        await recordAdapterSuccess(r.gssCode);
      } else {
        await recordAdapterFailure(r.gssCode, {
          kind: 'health',
          error: r.error ?? 'unknown',
          context: { label: r.label, addresses: r.addresses, collections: r.collections },
        });
      }
    }),
  );

  // Check PDF freshness (sequential to avoid hammering council servers)
  const pdfResults = await checkPdfFreshness();

  const summary = {
    checked: sampleResults.length,
    skipped_unconfigured: HEALTH_SAMPLES.length - samples.length,
    ok: sampleResults.filter(r => r.ok).length,
    failed: sampleResults.filter(r => !r.ok).length,
    failures: sampleResults.filter(r => !r.ok).map(r => ({ label: r.label, error: r.error })),
    pdf: pdfResults,
    ran_at: now,
  };

  console.log('[bins-health-check]', JSON.stringify(summary));
  return NextResponse.json(summary);
}
