/**
 * Web schedule ingestor for councils that publish bin collection dates
 * as structured HTML pages rather than PDFs.
 *
 * Currently used for:
 *  - Na h-Eileanan Siar (S12000013) — Lewis & Harris and Uist & Barra sub-pages
 *
 * Lewis and Harris pages embed full "Month Nth" dates — handled by regex.
 * Uist and Barra pages group dates under month headings with day-ordinals only
 * — handled by Claude Haiku (same model as PDF ingestor).
 */

import type { BinCollection } from './types';
import { upsertCollections } from './pdf-ingestor';
import { claudeText } from './llm';

export interface WebSchedulePage {
  gssCode: string;
  area: string;
  /** Canonical source page URL (for attribution in source_url column) */
  sourceUrl: string;
  binType: BinCollection['bin_type'];
  /** Fetch URLs — each page contains dates for one day-of-week route set */
  pageUrls: string[];
  /**
   * When true, use Claude Haiku to parse dates from the page text rather than
   * the regex parser. Use for pages where dates are day-ordinals under month
   * headings (e.g. "May: 12th, 26th") rather than full "May 12th" tokens.
   */
  useClaude?: boolean;
}

const MONTHS: Record<string, number> = {
  january: 1, february: 2, march: 3, april: 4, may: 5, june: 6,
  july: 7, august: 8, september: 9, october: 10, november: 11, december: 12,
};

/** Parse dates like "May 12th", "June 3rd", "April 21st" → "2026-05-12" */
function parseDateTokens(text: string): string[] {
  const results: string[] = [];
  const today = new Date();
  const currentYear = today.getFullYear();
  const todayStr = today.toISOString().slice(0, 10);

  // Match "Month Nth" patterns
  const pattern =
    /\b(january|february|march|april|may|june|july|august|september|october|november|december)\s+(\d{1,2})(?:st|nd|rd|th)?\b/gi;
  let match: RegExpExecArray | null;
  while ((match = pattern.exec(text)) !== null) {
    const month = MONTHS[match[1].toLowerCase()];
    const day = parseInt(match[2], 10);
    if (!month || !day) continue;

    // Use current year; if date is already past by >30 days, use next year
    const candidate = new Date(currentYear, month - 1, day);
    const diff = candidate.getTime() - today.getTime();
    const year = diff < -30 * 86400 * 1000 ? currentYear + 1 : currentYear;

    const iso = `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
    if (iso >= todayStr) results.push(iso);
  }
  return [...new Set(results)].sort();
}

/** Use Claude Haiku to extract dates from page text that has complex structure */
async function parseDatesWithClaude(
  text: string,
  area: string,
  binType: string,
): Promise<string[]> {
  const today = new Date().toISOString().slice(0, 10);
  const year = today.slice(0, 4);
  const prompt = `Extract bin collection dates from this council webpage for the ${area} area, bin type: ${binType}.

The page groups dates under month headings. Convert all day numbers to ISO dates.
Current year is ${year}. Only include dates from today (${today}) onwards.

Return ONLY a JSON array of ISO date strings, no markdown, no code fence.
Example: ["${year}-05-12","${year}-05-26","${year}-06-09"]

Page text:
${text.slice(0, 8000)}

Return ONLY the JSON array:`;

  const raw = (await claudeText(prompt, 2048)) || '[]';

  try {
    const dates = JSON.parse(raw) as string[];
    return dates.filter(d => typeof d === 'string' && d >= today).sort();
  } catch {
    console.error('[web-ingestor] Failed to parse Claude response:', raw.slice(0, 200));
    return [];
  }
}

async function fetchPageHtml(url: string): Promise<string> {
  const res = await fetch(url, {
    headers: {
      'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36',
      Accept: 'text/html,*/*',
    },
  });
  if (!res.ok) throw new Error(`Web fetch failed: ${res.status} ${url}`);
  return res.text();
}

/** Strip HTML tags and decode basic entities */
function stripHtml(html: string): string {
  return html
    .replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/<style[\s\S]*?<\/style>/gi, '')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&nbsp;/g, ' ')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

export async function ingestWebSchedule(
  page: WebSchedulePage,
): Promise<{ inserted: number; errors: number }> {
  console.log(`[web-ingestor] Ingesting ${page.area} (${page.gssCode}) — bin: ${page.binType}`);

  const allDates = new Set<string>();

  for (const url of page.pageUrls) {
    try {
      const html = await fetchPageHtml(url);
      const text = stripHtml(html);

      let dates: string[];
      if (page.useClaude) {
        dates = await parseDatesWithClaude(text, page.area, page.binType);
      } else {
        dates = parseDateTokens(text);
      }
      dates.forEach(d => allDates.add(d));
      console.log(`[web-ingestor]  ${url} → ${dates.length} dates`);
    } catch (err) {
      console.error(`[web-ingestor]  Failed to fetch/parse ${url}:`, err);
    }
  }

  const collections = [...allDates].map(date => ({
    bin_type: page.binType,
    date,
  }));

  console.log(
    `[web-ingestor] Total ${collections.length} unique dates for ${page.area}/${page.binType}`,
  );

  if (collections.length === 0) return { inserted: 0, errors: 1 };

  return upsertCollections(page.gssCode, page.area, page.sourceUrl, collections);
}
