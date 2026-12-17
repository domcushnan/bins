/**
 * London Borough of Haringey bin day adapter.
 * GSS: E09000014
 *
 * Custom Veolia waste portal on wastecollections.haringey.gov.uk
 * (same platform as Camden — different parsing on the collection page).
 *
 * Flow:
 *   1. POST /property/ with aj=true&search_property={pc} → JSON
 *      { status: 'OK'|'REDIRECT'|'FAIL', result: html|path }
 *   2. GET /property/{id} → HTML with <h3 class="service-name">…</h3>
 *      sections followed by "Last collection DD/MM/YYYY" and
 *      "Next collection DD/MM/YYYY" date strings + schedule text.
 *
 * Uses the wave-65 async parseAddresses for the REDIRECT-single-match path
 * (nested fetch to extract display string).
 */

import type { BinAddress, BinCollection } from '../types';
import { htmlScrapeAdapter } from '../factories/html-scrape';
import { dedupeCollections } from '../parsing';

export const GSS_CODE = 'E09000014';

const BASE_URL = 'https://wastecollections.haringey.gov.uk';

const BIN_TYPE_PATTERNS: ReadonlyArray<readonly [RegExp, BinCollection['bin_type']]> = [
  [/food/i, 'food'],
  [/recycl/i, 'recycling'],
  [/garden|green\s+waste/i, 'garden'],
  [/glass/i, 'glass'],
  [/clinical|medical/i, 'clinical'],
  [/non.recycl|rubbish|domestic|general|residual|black/i, 'general'],
];

const COLOUR_PATTERNS: ReadonlyArray<readonly [RegExp, string]> = [
  [/black|rubbish|non.recycl/i, 'black'],
  [/blue|recycl/i, 'blue'],
  [/green|garden/i, 'green'],
  [/brown|food/i, 'brown'],
  [/glass/i, 'clear'],
  [/purple/i, 'purple'],
];

function inferBinType(text: string): BinCollection['bin_type'] {
  for (const [re, t] of BIN_TYPE_PATTERNS) if (re.test(text)) return t;
  return 'other';
}
function inferColour(text: string): string {
  for (const [re, c] of COLOUR_PATTERNS) if (re.test(text)) return c;
  return 'unknown';
}

function parseHaringeyDate(raw: string): string | null {
  const m = raw.match(/^(\d{1,2})\/(\d{2})\/(\d{4})$/);
  return m ? `${m[3]}-${m[2]}-${m[1].padStart(2, '0')}` : null;
}

interface SearchResponse {
  status?: 'OK' | 'REDIRECT' | 'FAIL';
  result?: string;
}

export const haringeyAdapter = htmlScrapeAdapter({
  gss_code: GSS_CODE,

  addressUrl: () => `${BASE_URL}/property/`,
  addressRequestInit: (postcode) => ({
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      aj: 'true',
      search_property: postcode,
      id: '', if: '', gac: 'FALSE',
      search_subpremise: '', search_streetnumber: '',
      search_locality: '', search_postalcode: '',
    }).toString(),
  }),
  parseAddresses: async (text, postcode): Promise<BinAddress[]> => {
    let data: SearchResponse;
    try { data = JSON.parse(text) as SearchResponse; } catch { return []; }
    if (data.status === 'FAIL' || typeof data.result !== 'string') return [];

    if (data.status === 'REDIRECT') {
      const m = data.result.match(/\/property\/(\d+)/);
      if (!m) return [];
      const propId = m[1];

      let display = postcode;
      const res = await fetch(`${BASE_URL}/property/${propId}`).catch(() => null);
      if (res && res.ok) {
        const html = await res.text().catch(() => '');
        const dm = html.match(/<strong>([^<]+)<\/strong>/);
        if (dm) display = dm[1].trim();
      }
      return [{ uprn: propId, display, postcode }];
    }

    // Multi-match
    const out: BinAddress[] = [];
    const html = data.result;
    const re = /\/property\/(\d+)"[^>]*>([\s\S]*?)<\/a>/gi;
    let m: RegExpExecArray | null;
    while ((m = re.exec(html)) !== null) {
      const display = m[2].replace(/<[^>]+>/g, '').trim();
      if (display) out.push({ uprn: m[1], display, postcode });
    }
    if (out.length > 0) return out;

    // Fallback regex
    const re2 = /property\/(\d+)"[^>]*>([\s\S]*?)<\//gi;
    while ((m = re2.exec(html)) !== null) {
      const display = m[2].replace(/<[^>]+>/g, '').trim();
      if (display && !out.some(a => a.uprn === m![1])) {
        out.push({ uprn: m[1], display, postcode });
      }
    }
    return out;
  },

  collectionUrl: (address) => `${BASE_URL}/property/${encodeURIComponent(address.uprn)}`,
  parseCollections: (html): BinCollection[] => {
    const out: BinCollection[] = [];

    const serviceRe = /<h3 class="service-name">([\s\S]*?)<\/h3>([\s\S]*?)(?=<h3 class="service-name"|<\/main|$)/gi;
    let serviceMatch: RegExpExecArray | null;
    while ((serviceMatch = serviceRe.exec(html)) !== null) {
      const serviceName = serviceMatch[1].replace(/<[^>]+>/g, '').trim();
      const block = serviceMatch[2];

      const schedMatch = block.match(/<div>(.*?)<\/div>/i);
      const schedText = schedMatch ? schedMatch[1].replace(/<[^>]+>/g, '').trim() : '';

      const dateRe = /(\d{2}\/\d{2}\/\d{4})/g;
      const dates: string[] = [];
      let dm: RegExpExecArray | null;
      while ((dm = dateRe.exec(block)) !== null) {
        const iso = parseHaringeyDate(dm[1]);
        if (iso) dates.push(iso);
      }
      if (dates.length === 0) continue;

      const bin_type = inferBinType(serviceName);
      const colour = inferColour(serviceName);
      let frequency: BinCollection['frequency'] = 'unknown';
      if (/fortnightly/i.test(schedText)) frequency = 'fortnightly';
      else if (/every\s+(week|day)|weekly|daily/i.test(schedText)) frequency = 'weekly';
      else if (/every/i.test(schedText)) frequency = 'weekly';

      const today = new Date().toISOString().slice(0, 10);
      const futureDates = dates.filter(d => d >= today);
      const targetDates = futureDates.length > 0 ? futureDates : dates;

      for (const date of targetDates.slice(0, 2)) {
        out.push({ bin_type, date, colour, frequency });
      }
    }
    return dedupeCollections(out);
  },

  baseHeaders: { 'Origin': BASE_URL, 'Referer': `${BASE_URL}/` },
  dedupe: false,
});
