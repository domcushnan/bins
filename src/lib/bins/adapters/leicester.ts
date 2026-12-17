/**
 * Leicester City Council bin day adapter.
 * GSS: E06000016
 *
 * Biffa's WordPress admin-ajax — two POST form-encoded calls to the
 * same URL with different `action` params:
 *   1. action=get_uprn_api    + postcode=X
 *      → { anyType: [{ UPRNID, UPRNAddress }] }
 *   2. action=get_details_api + uprn=000000000000 (12-digit zero-padded)
 *      → { anyType: [{ ServiceModeDesc, ServiceDueDate: "dd/mm/yy" }] }
 */

import type { BinAddress, BinCollection } from '../types';
import { htmlScrapeAdapter } from '../factories/html-scrape';
import { dedupeCollections } from '../parsing';

export const GSS_CODE = 'E06000016';

const BASE_URL = 'https://biffaleicester.co.uk/wp-admin/admin-ajax.php';

interface BiffaAddressRow {
  UPRNID?: string;
  UPRNAddress?: string;
  uprn?: string;
  address?: string;
}
interface BiffaAddressResponse { anyType?: BiffaAddressRow[] }

interface BiffaCollectionEntry { ServiceModeDesc: string; ServiceDueDate: string }
interface BiffaCollectionResponse { anyType?: BiffaCollectionEntry[] }

const BIN_TYPE_PATTERNS: ReadonlyArray<readonly [RegExp, BinCollection['bin_type']]> = [
  [/food/i, 'food'],
  [/recycl/i, 'recycling'],
  [/garden|green\s+waste/i, 'garden'],
  [/glass/i, 'glass'],
  [/clinical|medical/i, 'clinical'],
  [/general|domestic|residual|rubbish|black|grey|gray/i, 'general'],
];

const COLOUR_PATTERNS: ReadonlyArray<readonly [RegExp, string]> = [
  [/black|general|domestic|residual/i, 'black'],
  [/blue|recycl/i, 'blue'],
  [/green|garden/i, 'green'],
  [/brown|food/i, 'brown'],
  [/glass/i, 'clear'],
  [/grey|gray/i, 'grey'],
];

function inferBinType(s: string): BinCollection['bin_type'] {
  for (const [re, t] of BIN_TYPE_PATTERNS) if (re.test(s)) return t;
  return 'other';
}
function inferColour(s: string): string {
  for (const [re, c] of COLOUR_PATTERNS) if (re.test(s)) return c;
  return 'unknown';
}

/** "dd/mm/yy" → "YYYY-MM-DD" (assumes 20YY) */
function parseDate(raw: string): string | null {
  const m = raw.match(/^(\d{1,2})\/(\d{2})\/(\d{2})$/);
  return m ? `${2000 + parseInt(m[3], 10)}-${m[2]}-${m[1].padStart(2, '0')}` : null;
}

function tryParseJson<T>(text: string): T | null {
  try { return JSON.parse(text) as T; } catch { return null; }
}

export const leicesterAdapter = htmlScrapeAdapter({
  gss_code: GSS_CODE,

  addressUrl: () => BASE_URL,
  addressRequestInit: (postcode) => ({
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ action: 'get_uprn_api', postcode }).toString(),
  }),
  parseAddresses: (text, postcode): BinAddress[] => {
    const json = tryParseJson<unknown>(text);
    const rows: BiffaAddressRow[] = Array.isArray(json)
      ? (json as BiffaAddressRow[])
      : ((json as BiffaAddressResponse)?.anyType ?? []);
    return rows
      .filter(r => (r.UPRNID || r.uprn) && (r.UPRNAddress || r.address))
      .map(r => ({
        uprn: String(r.UPRNID ?? r.uprn ?? '').trim(),
        display: String(r.UPRNAddress ?? r.address ?? '').trim(),
        postcode,
      }));
  },

  collectionUrl: () => BASE_URL,
  collectionRequestInit: (address) => ({
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      action: 'get_details_api',
      uprn: String(address.uprn).replace(/\D/g, '').padStart(12, '0'),
    }).toString(),
  }),
  parseCollections: (text): BinCollection[] => {
    const data = tryParseJson<BiffaCollectionResponse>(text);
    if (!data || !Array.isArray(data.anyType)) return [];

    const today = new Date().toISOString().slice(0, 10);
    const cutoff = new Date();
    cutoff.setDate(cutoff.getDate() + 56);
    const cutoffStr = cutoff.toISOString().slice(0, 10);

    const out: BinCollection[] = [];
    for (const entry of data.anyType) {
      const iso = parseDate(entry.ServiceDueDate ?? '');
      if (!iso || iso < today || iso > cutoffStr) continue;
      out.push({
        bin_type: inferBinType(entry.ServiceModeDesc),
        date: iso,
        colour: inferColour(entry.ServiceModeDesc),
        frequency: 'fortnightly',
      });
    }
    return dedupeCollections(out);
  },

  baseHeaders: {
    'Origin': 'https://biffaleicester.co.uk',
    'Referer': 'https://biffaleicester.co.uk/services/waste-collection-days/',
  },
  dedupe: false,
});

export { GSS_CODE as LEICESTER_GSS_CODE };
