/**
 * London Borough of Bromley bin day adapter.
 * GSS: E09000006
 *
 * SocietyWorks WasteWorks platform — identical shape to Bexley:
 *   1. POST /waste with postcode={pc} → HTML <option> dropdown
 *   2. GET /waste/{uprn}?page_loading=1 → HTML; retry-while loading via factory.
 */

import type { BinAddress, BinCollection } from '../types';
import { htmlScrapeAdapter } from '../factories/html-scrape';
import { dedupeCollections } from '../parsing';

const GSS_CODE = 'E09000006';
const BASE_URL = 'https://recyclingservices.bromley.gov.uk/waste';

const BIN_TYPE_PATTERNS: ReadonlyArray<readonly [RegExp, BinCollection['bin_type']]> = [
  [/food|caddy/i, 'food'],
  [/recycl|paper|card/i, 'recycling'],
  [/garden|green\s+waste/i, 'garden'],
  [/glass/i, 'glass'],
  [/clinical|medical/i, 'clinical'],
  [/rubbish|domestic|general|residual|black|grey/i, 'general'],
];

const COLOUR_PATTERNS: ReadonlyArray<readonly [RegExp, string]> = [
  [/black|rubbish|domestic/i, 'black'],
  [/blue|recycl/i, 'blue'],
  [/green|garden/i, 'green'],
  [/brown|food|caddy/i, 'brown'],
  [/glass/i, 'clear'],
  [/grey|gray/i, 'grey'],
];

function inferBinType(text: string): BinCollection['bin_type'] {
  for (const [re, t] of BIN_TYPE_PATTERNS) if (re.test(text)) return t;
  return 'other';
}
function inferColour(text: string): string {
  for (const [re, c] of COLOUR_PATTERNS) if (re.test(text)) return c;
  return 'unknown';
}

function parseLongDate(raw: string): string | null {
  const m = raw.match(/(\d{1,2})\s+([A-Za-z]+)\s+(\d{4})/);
  if (!m) return null;
  const months: Record<string, string> = {
    January: '01', February: '02', March: '03', April: '04',
    May: '05', June: '06', July: '07', August: '08',
    September: '09', October: '10', November: '11', December: '12',
  };
  const mo = months[m[2]];
  return mo ? `${m[3]}-${mo}-${m[1].padStart(2, '0')}` : null;
}

function parseAddresses(html: string, postcode: string): BinAddress[] {
  const out: BinAddress[] = [];
  const re = /<option\s+value="(\d+)"[^>]*>([^<]+)<\/option>/gi;
  let m: RegExpExecArray | null;
  while ((m = re.exec(html)) !== null) {
    const display = m[2].trim().replace(/\s+/g, ' ');
    if (m[1] && display) out.push({ uprn: m[1], display, postcode });
  }
  return out;
}

function parseCollections(html: string): BinCollection[] {
  const out: BinCollection[] = [];
  const blockRe = /<div[^>]+class="[^"]*waste-service-grid[^"]*"[^>]*>([\s\S]*?)(?=<div[^>]+class="[^"]*waste-service-grid|$)/gi;
  let blockMatch: RegExpExecArray | null;
  while ((blockMatch = blockRe.exec(html)) !== null) {
    const block = blockMatch[1];
    const text = block
      .replace(/<[^>]+>/g, ' ')
      .replace(/&amp;/g, '&').replace(/&nbsp;/g, ' ')
      .replace(/\s+/g, ' ').trim();

    const nameMatch = block.match(/<h3[^>]*class="[^"]*waste-service-name[^"]*"[^>]*>([\s\S]*?)<\/h3>/i);
    const nameText = nameMatch
      ? nameMatch[1].replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim()
      : text.slice(0, 80);

    const bin_type = inferBinType(nameText + ' ' + text);
    const colour = inferColour(nameText);

    let frequency: BinCollection['frequency'] = 'unknown';
    const freqMatch = text.match(/Frequency\s+([^\s].*?)(?:Next|$)/i);
    if (freqMatch) {
      const f = freqMatch[1].toLowerCase();
      if (/weekly/.test(f)) frequency = 'weekly';
      else if (/fortnightly|fortnight|alternate/.test(f)) frequency = 'fortnightly';
      else if (/monthly|4\s+week/.test(f)) frequency = 'monthly';
    }

    const dateMatch = text.match(/Next\s+collection\s+(\w+\s+\d{1,2}\s+[A-Za-z]+\s+\d{4})/i);
    if (!dateMatch) continue;
    const iso = parseLongDate(dateMatch[1]);
    if (!iso) continue;

    out.push({ bin_type, date: iso, colour, frequency });
  }
  return dedupeCollections(out);
}

export const bromleyAdapter = htmlScrapeAdapter({
  gss_code: GSS_CODE,
  addressUrl: () => BASE_URL,
  addressRequestInit: (postcode) => ({
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: `postcode=${encodeURIComponent(postcode)}`,
  }),
  parseAddresses,
  collectionUrl: (address) => `${BASE_URL}/${encodeURIComponent(address.uprn)}?page_loading=1`,
  collectionRequestInit: () => ({ headers: { 'x-requested-with': 'fetch' } }),
  parseCollections,
  baseHeaders: {
    'Origin': 'https://recyclingservices.bromley.gov.uk',
    'Referer': 'https://recyclingservices.bromley.gov.uk/',
  },
  collectionRetry: {
    whileMatches: /loading-indicator|Loading\.\.\./i,
    attempts: 5,
    delayMs: 3000,
  },
  dedupe: false,
});

export { GSS_CODE as BROMLEY_GSS_CODE };
