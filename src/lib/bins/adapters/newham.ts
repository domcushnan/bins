/**
 * London Borough of Newham bin day adapter.
 * GSS: E09000025
 *
 * Two plain HTTP calls on bincollection.newham.gov.uk:
 *   1. POST / with Address={pc} → HTML table with /Details/Index/{uprn} links
 *   2. GET /Details/Index/{uprn} → HTML cards "Your X Collection Day Next Tuesday 5/12/2026"
 *
 * Note: Newham switched from US-style m/d/yyyy to UK d/m/yyyy dates in
 * late 2026 (e.g. "18/12/2026" = 18 December). Dates are read as d/m/yyyy.
 */

import type { BinAddress, BinCollection } from '../types';
import { htmlScrapeAdapter } from '../factories/html-scrape';
import { dedupeCollections, safeFetch } from '../parsing';

const GSS_CODE = 'E09000025';
const BASE_URL = 'https://bincollection.newham.gov.uk';

const BASE_HEADERS = { 'Origin': BASE_URL, 'Referer': `${BASE_URL}/` };

/**
 * Newham is flaky from Node — works via curl but Node's undici occasionally
 * returns `TypeError: fetch failed` within ~50ms (looks like the Application
 * Gateway dropping the connection on first contact). One quick retry with a
 * jittered backoff makes it materially more reliable in production.
 *
 * Retries network errors / null responses only — HTTP error responses (non-2xx)
 * mean the server is up and refused the request, so retrying won't help.
 *
 * When a custom `fetcher` is set, the htmlScrapeAdapter factory skips its
 * baseHeaders merge, so we replicate it here.
 */
async function newhamFetcher(url: string, init?: RequestInit): Promise<Response | null> {
  const tag = `HtmlScrapeAdapter:${GSS_CODE}`;
  const mergedInit: RequestInit = {
    ...init,
    headers: { ...BASE_HEADERS, ...(init?.headers ?? {}) },
  };
  const first = await safeFetch(url, { ...mergedInit, tag });
  if (first !== null) return first;

  // 250ms base + 0–500ms jitter; total ~250–750ms before the retry.
  const delay = 250 + Math.floor(Math.random() * 500);
  await new Promise(r => setTimeout(r, delay));
  return safeFetch(url, { ...mergedInit, tag: `${tag}:retry` });
}

const BIN_TYPE_PATTERNS: ReadonlyArray<readonly [RegExp, BinCollection['bin_type']]> = [
  [/food\s+waste|food/i, 'food'],
  [/recycl/i, 'recycling'],
  [/garden|green\s+waste/i, 'garden'],
  [/glass/i, 'glass'],
  [/clinical|medical/i, 'clinical'],
  [/domestic|rubbish|general|residual/i, 'general'],
];

const COLOUR_PATTERNS: ReadonlyArray<readonly [RegExp, string]> = [
  [/black|domestic/i, 'black'],
  [/blue|recycl/i, 'blue'],
  [/green|garden/i, 'green'],
  [/brown|food/i, 'brown'],
  [/glass/i, 'clear'],
];

function inferBinType(text: string): BinCollection['bin_type'] {
  for (const [re, t] of BIN_TYPE_PATTERNS) if (re.test(text)) return t;
  return 'other';
}
function inferColour(text: string): string {
  for (const [re, c] of COLOUR_PATTERNS) if (re.test(text)) return c;
  return 'unknown';
}

/** "18/12/2026" → "2026-12-18" (UK d/m/yyyy, as the site shows since late 2026). */
export function parseNewhamDate(raw: string): string | null {
  const m = raw.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  if (!m) return null;
  const day = Number(m[1]);
  const month = Number(m[2]);
  if (month < 1 || month > 12 || day < 1 || day > 31) return null;
  return `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`;
}

export function parseAddresses(html: string, postcode: string): BinAddress[] {
  const out: BinAddress[] = [];
  const tableRows = html.match(/<tr[^>]*>[\s\S]*?<\/tr>/gi) ?? [];

  for (const row of tableRows) {
    const linkMatch = row.match(/\/Details\/Index\/(\d+)/);
    if (!linkMatch) continue;
    const cells = row.match(/<td[^>]*>([^<]*)<\/td>/gi) ?? [];
    const parts = cells
      .map(cell => cell.replace(/<[^>]+>/g, '').trim())
      .filter(t => t && t !== 'Select');
    const display = parts.join(', ').trim() || linkMatch[1];
    out.push({ uprn: linkMatch[1], display, postcode });
  }

  // Fallback to anchor-only extraction
  if (out.length === 0) {
    const re = /href="\/Details\/Index\/(\d+)"/gi;
    let m: RegExpExecArray | null;
    while ((m = re.exec(html)) !== null) {
      out.push({ uprn: m[1], display: m[1], postcode });
    }
  }
  return out;
}

export function parseCollections(html: string): BinCollection[] {
  const text = html
    .replace(/<script[^>]*>[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[^>]*>[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&amp;/g, '&').replace(/&nbsp;/g, ' ')
    .replace(/\s+/g, ' ').trim();

  const out: BinCollection[] = [];
  const SECTION_RE =
    /Your\s+(Domestic|Recycling|Food\s+Waste|Garden|Glass)\s+Collection\s+Day\s+([\s\S]*?)(?=Your\s+\w|Green\s+and|$)/gi;

  let sm: RegExpExecArray | null;
  while ((sm = SECTION_RE.exec(text)) !== null) {
    const serviceType = sm[1].trim();
    const content = sm[2].trim();

    if (/no\s+(?:domestic|recycling|food|garden)\s+collection\s+details|do\s+not\s+currently/i.test(content)) continue;

    const dateMatch = content.match(/(\d{1,2}\/\d{1,2}\/\d{4})/);
    if (!dateMatch) continue;
    const iso = parseNewhamDate(dateMatch[1]);
    if (!iso) continue;

    // Frequency from prev/next gap if available
    const prevMatch = content.match(/Previous[^0-9]*(\d{1,2}\/\d{1,2}\/\d{4})/);
    let frequency: BinCollection['frequency'] = 'weekly';
    if (prevMatch) {
      const prevIso = parseNewhamDate(prevMatch[1]);
      if (prevIso) {
        const gap = Math.round(
          (new Date(iso).getTime() - new Date(prevIso).getTime()) / 86400000,
        );
        frequency =
          gap <= 8 ? 'weekly' :
          gap <= 16 ? 'fortnightly' :
          gap <= 35 ? 'monthly' : 'unknown';
      }
    }

    out.push({
      bin_type: inferBinType(serviceType),
      date: iso,
      colour: inferColour(serviceType),
      frequency,
    });
  }

  return dedupeCollections(out);
}

export const newhamAdapter = htmlScrapeAdapter({
  gss_code: GSS_CODE,
  addressUrl: () => `${BASE_URL}/`,
  addressRequestInit: (postcode) => ({
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ Address: postcode }).toString(),
  }),
  parseAddresses,
  collectionUrl: (address) => `${BASE_URL}/Details/Index/${encodeURIComponent(address.uprn)}`,
  parseCollections,
  // baseHeaders are applied inside newhamFetcher (the factory's automatic
  // merge is skipped when a custom fetcher is set).
  fetcher: newhamFetcher,
  dedupe: false,
});

export { GSS_CODE as NEWHAM_GSS_CODE };
