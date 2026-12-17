/**
 * One-time (and annual) bin PDF/web-schedule ingest script.
 * Run with: npm run ingest:pdfs
 *
 * Ingests:
 *  - Causeway Coast & Glens (N09000004): 4 area PDFs
 *  - Na h-Eileanan Siar (S12000013): structured HTML schedule pages
 *
 * Requires env vars: BINS_SUPABASE_URL, BINS_SUPABASE_SERVICE_KEY,
 * and one of BINS_ANTHROPIC_API_KEY or ANTHROPIC_API_KEY.
 */

import { PDF_SOURCES, WEB_SCHEDULE_SOURCES } from '../src/lib/bins/pdf-sources';
import { ingestPdf } from '../src/lib/bins/pdf-ingestor';
import { ingestWebSchedule } from '../src/lib/bins/web-schedule-ingestor';

async function main() {
  console.log('=== Bin PDF/Web Schedule Ingestor ===');
  console.log(`PDF sources: ${PDF_SOURCES.length}, Web sources: ${WEB_SCHEDULE_SOURCES.length}`);
  console.log('');

  // Ingest PDFs (Causeway Coast and Glens)
  for (const source of PDF_SOURCES) {
    console.log(`\n--- PDF: ${source.area} (${source.gssCode}) ---`);
    try {
      const result = await ingestPdf(source);
      console.log(`  inserted=${result.inserted} errors=${result.errors}`);
    } catch (err) {
      console.error(`  FAILED:`, err);
    }
  }

  // Ingest web schedule pages (Na h-Eileanan Siar)
  for (const page of WEB_SCHEDULE_SOURCES) {
    console.log(`\n--- Web: ${page.area} / ${page.binType} (${page.gssCode}) ---`);
    try {
      const result = await ingestWebSchedule(page);
      console.log(`  inserted=${result.inserted} errors=${result.errors}`);
    } catch (err) {
      console.error(`  FAILED:`, err);
    }
  }

  console.log('\n=== Done ===');
}

main().catch(err => {
  console.error('Fatal:', err);
  process.exit(1);
});
