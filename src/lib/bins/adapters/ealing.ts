/**
 * London Borough of Ealing bin day adapter.
 * GSS: E09000009
 *
 * Two POST endpoints returning JSON:
 *   1. POST /GetAddress     form-encoded Postcode=X
 *      → { param2: [{ Value: UPRN, Text: address }] }
 *   2. POST /FindCollection JSON body { UPRN: number }
 *      → { param2: [{ Service, collectionDate: ["dd/mm/yyyy"], collectionSchedule }] }
 *
 * Wired via htmlScrapeAdapter because the two POSTs use different
 * Content-Types (form vs JSON) — jsonApiAdapter's shared requestInit
 * can't express that. The text responses are JSON-parsed inside
 * parseAddresses / parseCollections.
 */

import type { BinAddress, BinCollection } from '../types';
import { htmlScrapeAdapter } from '../factories/html-scrape';
import { dedupeCollections } from '../parsing';

export const EALING_GSS_CODE = 'E09000009';

const BASE_URL = 'https://www.ealing.gov.uk/site/custom_scripts/WasteCollectionWS/home';

interface EalingAddressItem { Value: string; Text: string }
interface EalingAddressResponse { param2?: EalingAddressItem[] }

interface EalingCollectionItem {
  Service: string;
  collectionDate?: string[];
  collectionDateString?: string;
  collectionSchedule?: string;
}
interface EalingCollectionResponse { param2?: EalingCollectionItem[] }

const BIN_TYPE_PATTERNS: ReadonlyArray<readonly [RegExp, BinCollection['bin_type']]> = [
  [/food/i, 'food'],
  [/recycl/i, 'recycling'],
  [/garden|green\s*waste/i, 'garden'],
  [/glass/i, 'glass'],
  [/clinical|medical/i, 'clinical'],
  [/rubbish|residual|general|black/i, 'general'],
];

const COLOUR_PATTERNS: ReadonlyArray<readonly [RegExp, string]> = [
  [/black|rubbish|residual/i, 'black'],
  [/blue|recycl/i, 'blue'],
  [/green|garden/i, 'green'],
  [/brown|food/i, 'brown'],
  [/glass/i, 'clear'],
  [/purple/i, 'purple'],
];

function inferBinType(s: string): BinCollection['bin_type'] {
  for (const [re, t] of BIN_TYPE_PATTERNS) if (re.test(s)) return t;
  return 'other';
}
function inferColour(s: string): string {
  for (const [re, c] of COLOUR_PATTERNS) if (re.test(s)) return c;
  return 'unknown';
}

/** "dd/mm/yyyy" → "YYYY-MM-DD" */
function parseDate(raw: string): string | null {
  const m = raw.trim().match(/^(\d{1,2})\/(\d{2})\/(\d{4})$/);
  return m ? `${m[3]}-${m[2]}-${m[1].padStart(2, '0')}` : null;
}

function inferFreq(schedule?: string): BinCollection['frequency'] {
  if (!schedule) return 'unknown';
  if (/fort/i.test(schedule)) return 'fortnightly';
  if (/week|wk/i.test(schedule) && !/fort/i.test(schedule)) return 'weekly';
  return 'unknown';
}

function tryParseJson<T>(text: string): T | null {
  try { return JSON.parse(text) as T; } catch { return null; }
}

export const ealingAdapter = htmlScrapeAdapter({
  gss_code: EALING_GSS_CODE,

  addressUrl: () => `${BASE_URL}/GetAddress`,
  addressRequestInit: (postcode) => ({
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ Postcode: postcode }).toString(),
  }),
  parseAddresses: (text, postcode): BinAddress[] => {
    const data = tryParseJson<EalingAddressResponse>(text);
    if (!data || !Array.isArray(data.param2)) return [];
    return data.param2
      .filter(item => item.Value && item.Value !== '0000000000000000')
      .map(item => ({ uprn: item.Value, display: item.Text.trim(), postcode }));
  },

  collectionUrl: () => `${BASE_URL}/FindCollection`,
  collectionRequestInit: (address) => ({
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ UPRN: Number(address.uprn) }),
  }),
  parseCollections: (text): BinCollection[] => {
    const data = tryParseJson<EalingCollectionResponse>(text);
    if (!data || !Array.isArray(data.param2) || data.param2.length === 0) return [];
    const out: BinCollection[] = [];
    for (const item of data.param2) {
      const rawDate = item.collectionDate?.[0] ?? item.collectionDateString ?? '';
      const iso = parseDate(rawDate);
      if (!iso) continue;
      out.push({
        bin_type: inferBinType(item.Service),
        date: iso,
        colour: inferColour(item.Service),
        frequency: inferFreq(item.collectionSchedule),
      });
    }
    return dedupeCollections(out);
  },

  baseHeaders: {
    'Origin': 'https://www.ealing.gov.uk',
    'Referer': 'https://www.ealing.gov.uk/site/custom_scripts/wasteCollectionWS/',
  },
  dedupe: false, // parseCollections already dedupes
});
