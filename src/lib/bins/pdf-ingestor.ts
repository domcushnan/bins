import type { BinCollection } from './types';
import { binsDb } from './db';
import { claudeText } from './llm';

// Use pdfjs-dist (v5, ESM) to extract text from a PDF URL
async function extractPdfText(url: string): Promise<string> {
  const res = await fetch(url, {
    headers: {
      'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36',
      'Accept': 'application/pdf,*/*',
    },
  });
  if (!res.ok) throw new Error(`PDF fetch failed: ${res.status} ${url}`);
  const buffer = await res.arrayBuffer();

  // pdfjs-dist v5 uses ESM — dynamic import required
  const pdfjsLib = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const doc = await pdfjsLib.getDocument({ data: buffer }).promise;
  const pages: string[] = [];
  for (let i = 1; i <= doc.numPages; i++) {
    const page = await doc.getPage(i);
    const content = await page.getTextContent();
    pages.push(
      content.items
        .filter(item => 'str' in item)
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        .map(item => (item as any).str as string)
        .join(' '),
    );
  }
  return pages.join('\n');
}

// Use Claude Haiku to parse PDF text into structured collection data
async function parsePdfWithClaude(
  text: string,
  area: string,
  gssCode: string,
): Promise<Array<{ bin_type: BinCollection['bin_type']; date: string }>> {
  const year = new Date().toISOString().slice(0, 4);
  const prompt = `Extract bin collection dates from this council PDF calendar for the ${area} area (GSS: ${gssCode}).

Return ONLY a JSON array with no markdown, no code fence. Each item must have:
- "bin_type": one of "general", "recycling", "garden", "food", "glass", "clinical", "other"
- "date": ISO date string "YYYY-MM-DD"

Include only dates from today onwards. Infer the year from context (current year is ${year}).
If the calendar shows day+month without year, use ${year} unless clearly in a past month.

For bin types:
- Black/grey/refuse/residual/landfill bin → "general"
- Blue/recycling/mixed recycling bin → "recycling"
- Brown/green/garden/organic waste → "garden"
- Food waste/food caddy → "food"
- Glass → "glass"

PDF text:
${text.slice(0, 12000)}

Return ONLY the JSON array: [{"bin_type":"general","date":"YYYY-MM-DD"},...]`;

  const raw = (await claudeText(prompt, 8192)) || '[]';

  // Strip markdown code fences if present
  const cleaned = raw
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```\s*$/, '')
    .trim();

  // If the JSON appears truncated (no closing bracket), attempt to salvage
  // completed entries by appending closing brackets
  const toparse = cleaned.endsWith(']') ? cleaned : cleaned + ']';

  try {
    return JSON.parse(toparse) as Array<{ bin_type: BinCollection['bin_type']; date: string }>;
  } catch {
    console.error('[pdf-ingestor] Failed to parse Claude response:', cleaned.slice(0, 200));
    return [];
  }
}

export interface PdfSource {
  gssCode: string;
  area: string;
  url: string;
}

export async function ingestPdf(source: PdfSource): Promise<{ inserted: number; errors: number }> {
  console.log(`[pdf-ingestor] Ingesting ${source.area} (${source.gssCode}) from ${source.url}`);

  const text = await extractPdfText(source.url);
  console.log(`[pdf-ingestor] Extracted ${text.length} chars from PDF`);

  const collections = await parsePdfWithClaude(text, source.area, source.gssCode);
  console.log(`[pdf-ingestor] Claude parsed ${collections.length} collection dates`);

  if (collections.length === 0) return { inserted: 0, errors: 1 };

  return upsertCollections(source.gssCode, source.area, source.url, collections);
}

export async function upsertCollections(
  gssCode: string,
  area: string,
  sourceUrl: string,
  collections: Array<{ bin_type: BinCollection['bin_type']; date: string }>,
): Promise<{ inserted: number; errors: number }> {
  let inserted = 0;
  let errors = 0;

  for (const c of collections) {
    const { error } = await binsDb
      .from('bin_pdf_schedules')
      .upsert(
        {
          gss_code: gssCode,
          area,
          bin_type: c.bin_type,
          collection_date: c.date,
          source_url: sourceUrl,
          ingested_at: new Date().toISOString(),
        },
        { onConflict: 'gss_code,area,bin_type,collection_date' },
      );

    if (error) {
      errors++;
      console.error('[pdf-ingestor] Upsert error:', error.message);
    } else {
      inserted++;
    }
  }

  console.log(`[pdf-ingestor] Done: ${inserted} inserted, ${errors} errors`);
  return { inserted, errors };
}

// Query the table for a specific council + area
export async function getPdfCollections(gssCode: string, area: string): Promise<BinCollection[]> {
  const today = new Date().toISOString().slice(0, 10);
  const { data, error } = await binsDb
    .from('bin_pdf_schedules')
    .select('bin_type, collection_date')
    .eq('gss_code', gssCode)
    .eq('area', area)
    .gte('collection_date', today)
    .order('collection_date', { ascending: true })
    .limit(60);

  if (error || !data) return [];

  return data.map(row => ({
    bin_type: row.bin_type as BinCollection['bin_type'],
    date: row.collection_date as string,
    colour: inferColour(row.bin_type as string),
    frequency: (row.bin_type === 'general' ? 'fortnightly' : 'weekly') as BinCollection['frequency'],
  }));
}

function inferColour(bin_type: string): string {
  const map: Record<string, string> = {
    general: 'black',
    recycling: 'blue',
    garden: 'brown',
    food: 'green',
    glass: 'clear',
    clinical: 'yellow',
    other: 'unknown',
  };
  return map[bin_type] ?? 'unknown';
}
