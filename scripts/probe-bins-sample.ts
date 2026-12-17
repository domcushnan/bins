/**
 * Local dry-run of the bins health probe.
 *
 * Runs a chosen subset of councils through probeAdapter() with
 * writeBack: false, so no production rows are touched. Prints a table
 * of results.
 *
 * Usage:
 *   npm run probe                   # default sample
 *   npm run probe -- all            # every council (long)
 *   npm run probe -- E08000001 ...  # specific GSS codes
 */

import { probeAdapter } from '../src/lib/bins/health/probe';
import { loadTestPostcodes } from '../src/lib/bins/health/test-postcodes';

// One representative council per factory type, covering each region.
// Picked to catch breakage across adapter types, not a random sample.
const DEFAULT_SAMPLE = [
  'E08000001', // Bolton — verint-gm 5-step
  'E08000020', // ← buggy intentional miss to prove probe handles no_adapter
  'E08000037', // Gateshead — sessionFlowAdapter via proxy fetcher
  'E08000038', // Barnsley — 5-step ASP.NET MVC sessionFlowAdapter
  'E09000017', // Hillingdon — Firmstep dynamic form action sessionFlow
  'E09000022', // Lambeth — Whitespace JSON 3-step jsonApiAdapter
  'E09000028', // Southwark — htmlScrapeAdapter JSONP+HTML
  'E09000030', // Tower Hamlets — jsonApi (postcodes.io + ArcGIS) hybrid
  'S12000030', // Stirling — _recollect helper
  'S12000023', // Orkney — staticMapAdapter
  'S12000027', // Shetland — Jadu CMS hybrid
  'W06000018', // Caerphilly — Recollect via proxy fetcher
  'W06000023', // Powys — Puppeteer collection / jsonApi address hybrid
  'N09000001', // Antrim & Newtownabbey — Kentico Delta via proxy
  'N09000004', // Causeway Coast — pdfAdapter
];

interface Row {
  gss: string;
  postcode: string;
  outcome: string;
  ms: number;
  detail: string;
}

async function main(): Promise<void> {
  const argv = process.argv.slice(2);
  let targets: string[];
  if (argv.length === 0) {
    targets = DEFAULT_SAMPLE;
  } else if (argv[0] === 'all') {
    targets = Object.keys(loadTestPostcodes());
  } else {
    targets = argv;
  }

  console.log(`Probing ${targets.length} council(s) — writeBack: false`);
  console.log('─'.repeat(100));

  // Run sequentially so output streams nicely. Parallel is in the cron route.
  const rows: Row[] = [];
  let okCount = 0;
  let addressesOnlyCount = 0;
  let failedCount = 0;

  for (const gss of targets) {
    process.stdout.write(`${gss.padEnd(10)} … `);
    const t0 = Date.now();
    const r = await probeAdapter(gss, { writeBack: false });
    const elapsed = Date.now() - t0;

    const o = r.outcome;
    let outcomeLabel = o.kind;
    let detail = '';

    switch (o.kind) {
      case 'ok':
        outcomeLabel = '✓ ok';
        detail = `addresses=${o.addresses} collections=${o.collections}`;
        okCount += 1;
        break;
      case 'addresses_only':
        outcomeLabel = '~ addresses_only';
        detail = `addresses=${o.addresses} (${o.note})`;
        addressesOnlyCount += 1;
        break;
      case 'no_addresses':
        outcomeLabel = '✗ no_addresses';
        failedCount += 1;
        break;
      case 'no_postcode':
        outcomeLabel = '· no_postcode';
        break;
      case 'no_adapter':
        outcomeLabel = '· no_adapter';
        break;
      case 'timeout':
        outcomeLabel = `✗ timeout@${o.failedAt}`;
        failedCount += 1;
        break;
      case 'error':
        outcomeLabel = `✗ error@${o.failedAt}`;
        detail = o.error.slice(0, 60);
        failedCount += 1;
        break;
    }

    rows.push({
      gss,
      postcode: r.postcode ?? '-',
      outcome: outcomeLabel,
      ms: elapsed,
      detail,
    });

    console.log(`${outcomeLabel.padEnd(20)} ${String(elapsed).padStart(5)}ms  ${detail}`);
  }

  console.log('─'.repeat(100));
  console.log(`Summary: ok=${okCount} addresses_only=${addressesOnlyCount} failed=${failedCount} other=${rows.length - okCount - addressesOnlyCount - failedCount}`);
  console.log(`Total time: ${rows.reduce((s, r) => s + r.ms, 0) / 1000}s`);
}

main().catch((err) => {
  console.error('script error:', err);
  process.exit(1);
});
