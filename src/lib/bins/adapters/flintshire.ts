/**
 * Flintshire County Council (Sir y Fflint) bin day adapter.
 * GSS: W06000005
 *
 * Hybrid (pembrokeshire pattern):
 *   1. JSON GET /FCC_BinDay/Home/FindAddresses?part=&pcode={pc}
 *      → [{ UNIQUEIDENTIFIER, FULLADD, POSTCODE }]
 *   2. HTML POST /FCC_BinDay/Home/Details2/{uprn}
 *      → server-rendered table rows (bg-color white/palegreen).
 */

import { load } from 'cheerio';
import { collectionDateKey } from '../collection-time';
import type { BinAddress, BinCollection } from '../types';
import type { BinAdapter } from './base';
import { jsonApiAdapter } from '../factories/json-api';
import { htmlScrapeAdapter } from '../factories/html-scrape';

const GSS_CODE = 'W06000005';

const BASE_URL = 'https://digital.flintshire.gov.uk/FCC_BinDay';
const FIND_ADDRESSES_URL = `${BASE_URL}/Home/FindAddresses`;
const DETAILS_URL = `${BASE_URL}/Home/Details2`;

interface FlintshireAddress {
  UNIQUEIDENTIFIER: string;
  FULLADD: string;
  POSTCODE: string;
}

const TYPE_PATTERNS: ReadonlyArray<readonly [RegExp, BinCollection['bin_type']]> = [
  [/non.?recycl/i, 'general'],
  [/recycl.*food|food.*recycl/i, 'recycling'],
  [/recycl/i, 'recycling'],
  [/food\s*waste|food/i, 'food'],
  [/garden|green\s*waste|brown\s*bin/i, 'garden'],
  [/glass/i, 'glass'],
  [/clinical|medical/i, 'clinical'],
  [/black\s*bin|general|residual|rubbish|non.?recycl/i, 'general'],
];

const COLOUR_PATTERNS: ReadonlyArray<readonly [RegExp, string]> = [
  [/black/i, 'black'],
  [/blue/i, 'blue'],
  [/green/i, 'green'],
  [/brown/i, 'brown'],
  [/purple/i, 'purple'],
  [/red/i, 'red'],
  [/yellow/i, 'yellow'],
  [/silver|grey|gray/i, 'grey'],
  [/orange/i, 'orange'],
];

function inferBinType(text: string): BinCollection['bin_type'] {
  for (const [re, t] of TYPE_PATTERNS) if (re.test(text)) return t;
  return 'other';
}

function inferColour(text: string): string {
  for (const [re, c] of COLOUR_PATTERNS) if (re.test(text)) return c;
  if (/black\s*bin/i.test(text)) return 'black';
  if (/food/i.test(text) && !/recycl/i.test(text)) return 'green';
  return 'unknown';
}

function parseDate(raw: string): string | null {
  const m = raw.match(/(\d{2})\/(\d{2})\/(\d{4})/);
  return m ? collectionDateKey(`${m[3]}-${m[2]}-${m[1]}`) : null;
}

const addressLookup = jsonApiAdapter({
  gss_code: GSS_CODE,
  addressUrl: (postcode) =>
    `${FIND_ADDRESSES_URL}?part=&pcode=${encodeURIComponent(postcode)}`,
  parseAddresses: (json, postcode): BinAddress[] => {
    if (!Array.isArray(json)) return [];
    return (json as FlintshireAddress[]).map(a => ({
      uprn: a.UNIQUEIDENTIFIER,
      display: a.FULLADD,
      postcode: a.POSTCODE || postcode,
    }));
  },
  collectionUrl: () => '',
  parseCollections: () => [],
});

export function parseCollectionHtml(html: string): BinCollection[] {
  const $ = load(html);
  const out: BinCollection[] = [];
  const seen = new Set<string>();
  // The final collection has no following row or horizontal rule.
  for (const row of $('div[style]').toArray()) {
    if (!/background-color:\s*(white|palegreen)\b/i.test($(row).attr('style') ?? '')) continue;
    const cols = $(row).children('div[class*="col-lg-"]').toArray()
      .map(cell => $(cell).text().replace(/\s+/g,' ').trim());
    if (cols.length < 3) continue;
    const dateStr = cols[0];
    const typeStr = cols[2];

    if (!dateStr.match(/\d{2}\/\d{2}\/\d{4}/)) continue;

    // AHP "*New Round*" entry handling
    if (/^\*New Round\*/i.test(typeStr) && !/recycl|food|garden|glass|black|general/i.test(typeStr)) {
      const iso = parseDate(dateStr);
      if (!iso) continue;
      const key = `${iso}:other:ahp`;
      if (seen.has(key)) continue;
      seen.add(key);
      out.push({
        bin_type: 'other',
        date: iso,
        colour: 'unknown',
        frequency: 'unknown',
        dateSource: 'council',
        notes: typeStr.replace(/^\*|\*$/g, '').trim() || undefined,
      });
      continue;
    }

    const iso = parseDate(dateStr);
    if (!iso) continue;
    const binType = inferBinType(typeStr);
    const key = `${iso}:${binType}`;
    if (seen.has(key)) continue;
    seen.add(key);

    out.push({
      bin_type: binType,
      date: iso,
      colour: inferColour(typeStr),
      frequency: 'unknown',
      dateSource: 'council',
      notes: typeStr || undefined,
    });
  }

  // One published row can cover two containers on the same day.
  for (const row of out.slice()) {
    if (row.bin_type === 'recycling' && /food/i.test(row.notes ?? '') && !seen.has(row.date + ':food')) {
      out.push({ ...row, bin_type: 'food', colour: 'green' });
      seen.add(row.date + ':food');
    }
  }
  return out.sort((a,b) => a.date.localeCompare(b.date));
}

const collectionLookup = htmlScrapeAdapter({
  gss_code: GSS_CODE,
  addressUrl: () => '',
  parseAddresses: () => [],
  collectionUrl: (address) => `${DETAILS_URL}/${encodeURIComponent(address.uprn)}`,
  collectionRequestInit: () => ({ method: 'POST' }),
  parseCollections: parseCollectionHtml,
  dedupe: false, // parseCollectionHtml dedupes already
});

export const flintshireAdapter: BinAdapter = {
  lookupAddresses: addressLookup.lookupAddresses,
  getCollections: collectionLookup.getCollections,
};

export { GSS_CODE as FLINTSHIRE_GSS_CODE };
