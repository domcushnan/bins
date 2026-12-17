/**
 * London Borough of Brent bin day adapter.
 * GSS: E09000005
 *
 * SocietyWorks WasteWorks variant on recyclingservices.brent.gov.uk:
 *   1. POST /waste with postcode={pc} → HTML <option> dropdown
 *   2. GET /waste/{id} → HTML; population is async, returns
 *      "Loading your bin days…" on first hits. Retry-while via factory.
 *
 * Brent's collection HTML differs from Bexley/Bromley — uses
 *   h3.waste-service-name + dl.govuk-summary-list with "Next collection"
 *   "Monday, 12 May" entries (no year in the date string).
 */

import type { BinAddress, BinCollection } from '../types';
import { htmlScrapeAdapter } from '../factories/html-scrape';
import { dedupeCollections } from '../parsing';

export const BRENT_GSS_CODE = 'E09000005';
const BASE_URL = 'https://recyclingservices.brent.gov.uk/waste';

const BIN_TYPE_PATTERNS: ReadonlyArray<readonly [RegExp, BinCollection['bin_type']]> = [
  [/food/i, 'food'],
  [/recycl|co-mingl/i, 'recycling'],
  [/garden|green\s*waste/i, 'garden'],
  [/glass/i, 'glass'],
  [/clinical|medical/i, 'clinical'],
  [/rubbish|residual|general|domestic|black|grey/i, 'general'],
];

const COLOUR_PATTERNS: ReadonlyArray<readonly [RegExp, string]> = [
  [/black|rubbish|general|domestic/i, 'black'],
  [/blue|recycl/i, 'blue'],
  [/green|garden/i, 'green'],
  [/brown|food/i, 'brown'],
  [/glass/i, 'clear'],
  [/grey|gray/i, 'grey'],
];

const MONTHS: Record<string, string> = {
  january: '01', february: '02', march: '03', april: '04',
  may: '05', june: '06', july: '07', august: '08',
  september: '09', october: '10', november: '11', december: '12',
};

function inferBinType(text: string): BinCollection['bin_type'] {
  for (const [re, t] of BIN_TYPE_PATTERNS) if (re.test(text)) return t;
  return 'other';
}
function inferColour(text: string): string {
  for (const [re, c] of COLOUR_PATTERNS) if (re.test(text)) return c;
  return 'unknown';
}

/**
 * Parse "Monday, 12 May" → YYYY-MM-DD. Uses current year; if the resulting
 * date is more than 30 days in the past, assume next year.
 */
function parseBrentDate(raw: string): string | null {
  const cleaned = raw.replace(/^[A-Za-z]+,\s*/, '').trim();
  const m = cleaned.match(/^(\d{1,2})\s+([A-Za-z]+)(?:\s+(\d{4}))?$/);
  if (!m) return null;
  const day = m[1].padStart(2, '0');
  const month = MONTHS[m[2].toLowerCase()];
  if (!month) return null;
  const year = m[3] ? parseInt(m[3]) : new Date().getFullYear();
  const iso = `${year}-${month}-${day}`;
  const cutoff = new Date();
  cutoff.setDate(cutoff.getDate() - 30);
  return new Date(iso) < cutoff ? `${year + 1}-${month}-${day}` : iso;
}

function stripTags(html: string): string {
  return html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
}

function parseAddresses(html: string, postcode: string): BinAddress[] {
  const out: BinAddress[] = [];
  const re = /<option\s+value="(\d+)"\s*>([^<]+)<\/option>/gi;
  let m: RegExpExecArray | null;
  while ((m = re.exec(html)) !== null) {
    const display = m[2].trim();
    if (m[1] && display) out.push({ uprn: m[1], display, postcode });
  }
  return out;
}

function parseCollections(html: string): BinCollection[] {
  const collStart = html.indexOf('waste__collections');
  if (collStart < 0) return [];
  const collHtml = html.slice(collStart);

  const serviceRe = /<h3[^>]*waste-service-name[^>]*>([\s\S]*?)<\/h3>/gi;
  const services: Array<{ name: string; startIdx: number }> = [];
  let serviceMatch: RegExpExecArray | null;
  while ((serviceMatch = serviceRe.exec(collHtml)) !== null) {
    services.push({
      name: stripTags(serviceMatch[1]),
      startIdx: serviceMatch.index + serviceMatch[0].length,
    });
  }

  const out: BinCollection[] = [];
  for (let i = 0; i < services.length; i++) {
    const service = services[i];
    const endIdx = i + 1 < services.length ? services[i + 1].startIdx : collHtml.length;
    const chunk = collHtml.slice(service.startIdx, endIdx);

    const bin_type = inferBinType(service.name);
    const colour = inferColour(service.name);

    const nextRe = /Next\s+collection[^<]*<\/dt>\s*<dd[^>]*>([^<]+)/gi;
    let dateMatch: RegExpExecArray | null;
    while ((dateMatch = nextRe.exec(chunk)) !== null) {
      const rawDate = dateMatch[1].trim().replace(/\(.*?\)/g, '').trim();
      const iso = parseBrentDate(rawDate);
      if (!iso) continue;

      let frequency: BinCollection['frequency'] = 'unknown';
      if (/fortnightly/i.test(service.name) || /fortnightly/i.test(chunk)) frequency = 'fortnightly';
      else if (/weekly|every\s+week/i.test(service.name) || /weekly/i.test(chunk)) frequency = 'weekly';

      out.push({ bin_type, date: iso, colour, frequency });
    }
  }
  return dedupeCollections(out);
}

export const brentAdapter = htmlScrapeAdapter({
  gss_code: BRENT_GSS_CODE,
  addressUrl: () => BASE_URL,
  addressRequestInit: (postcode) => ({
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ postcode }).toString(),
  }),
  parseAddresses,
  collectionUrl: (address) => `${BASE_URL}/${encodeURIComponent(address.uprn)}`,
  parseCollections,
  baseHeaders: { 'Referer': BASE_URL },
  collectionRetry: {
    whileMatches: 'Loading your bin days',
    attempts: 10,
    delayMs: 2000,
  },
  dedupe: false,
});
