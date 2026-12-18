/**
 * Bedford Borough Council bin day adapter.
 * GSS: E06000055
 *
 * Two public JSON APIs on Azure:
 *   1. /api/addresssearch/bypostcode?Postcode={pc}&Language=ENG
 *      → { data: [{ uprn, addressLine1..3, town, postcode }], isValid }
 *   2. /api/bincollections/residential/getbyuprn/{uprn}
 *      → { BinCollections: [[{ BinType, FeatureType, JobScheduledStart }]] }
 *      Note: BinCollections is an array of arrays.
 */

import type { BinAddress, BinCollection } from '../types';
import type { BinAdapter } from './base';
import { collectionDateKey, londonDateKey } from '../collection-time';
import { assertNotBlocked, dedupeCollections, safeFetch, normalisePostcode } from '../parsing';

export const GSS_CODE = 'E06000055';

const ADDRESS_API = 'https://bbcpro-jeapi.azurewebsites.net/api/addresssearch/bypostcode';
const BARTEC_API =
  'https://bbaz-as-prod-bartecapi.azurewebsites.net/api/bincollections/residential/getbyuprn';

interface BedfordAddress {
  uprn: string;
  addressLine1: string;
  addressLine2?: string;
  addressLine3?: string;
  town?: string;
  postcode?: string;
}

interface BedfordAddressResponse {
  data?: BedfordAddress[];
  isValid?: boolean;
}

interface BartecBinEntry {
  BinType?: string;
  FeatureType?: string;
  JobScheduledStart?: string; // "YYYY-MM-DDT00:00:00"
}

interface BartecResponse {
  BinCollections?: BartecBinEntry[][];
}

// Bedford uses "orange" recycling bins — keep council-specific patterns local.
const BIN_TYPE_PATTERNS: ReadonlyArray<readonly [RegExp, BinCollection['bin_type']]> = [
  [/food|caddy/i, 'food'],
  [/recycl|orange/i, 'recycling'],
  [/garden|green\s+waste/i, 'garden'],
  [/glass/i, 'glass'],
  [/clinical|medical/i, 'clinical'],
  [/general|domestic|residual|rubbish|black/i, 'general'],
];

const COLOUR_PATTERNS: ReadonlyArray<readonly [RegExp, string]> = [
  [/black/i, 'black'],
  [/orange|recycl/i, 'orange'],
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

async function readJson<T>(url: string): Promise<T> {
  const res = await safeFetch(url, {
    headers: { Accept: 'application/json', Referer: 'https://www.bedford.gov.uk/' },
    redirect: 'error',
  });
  const body = await res?.text() ?? '';
  assertNotBlocked(res, body, 'Bedford');
  if (!res?.ok) throw new Error('Bedford lookup unavailable');
  return JSON.parse(body);
}

const compact = (s: string) => s.toUpperCase().replace(/\s+/g, '');

async function lookupAddresses(raw: string): Promise<BinAddress[]> {
  const postcode = normalisePostcode(raw);
  const query = new URLSearchParams({ Postcode: compact(postcode), Language: 'ENG' });
  const result = await readJson<BedfordAddressResponse>(ADDRESS_API + '?' + query);
  if (!result?.isValid || !Array.isArray(result.data)) return [];
  const choices = new Map<string, BinAddress>();
  for (const row of result.data) {
    const uprn = String(row?.uprn ?? '').trim();
    if (!/^\d{5,12}$/.test(uprn) || compact(row.postcode ?? '') !== compact(postcode)) continue;
    const display = [row.addressLine1, row.addressLine2, row.addressLine3, row.town]
      .filter(Boolean).join(', ').trim();
    if (display && !choices.has(uprn)) choices.set(uprn, { uprn, display, postcode });
  }
  return [...choices.values()];
}

export function bedfordDates(data: BartecResponse, now = new Date()): BinCollection[] {
  if (!Array.isArray(data?.BinCollections)) throw new Error('Unexpected Bedford calendar');
  const today = londonDateKey(now);
  const out: BinCollection[] = [];
  for (const group of data.BinCollections) {
    if (!Array.isArray(group)) continue;
    for (const entry of group) {
      const date = entry?.JobScheduledStart?.slice(0, 10);
      const label = (entry?.BinType || entry?.FeatureType || '').trim();
      if (!label || !date || !collectionDateKey(date) || date < today) continue;
      const bin_type = inferBinType(label);
      if (bin_type === 'clinical') continue;
      out.push({
        bin_type, date, colour: inferColour(label), dateSource: 'council',
        frequency: 'unknown', notes: label,
      });
    }
  }
  return dedupeCollections(out).sort((a, b) => a.date.localeCompare(b.date));
}

export const bedfordAdapter: BinAdapter = {
  lookupAddresses,
  async getCollections({ postcode, uprn }) {
    if (!/^\d{5,12}$/.test(uprn)) return [];
    const offered = await lookupAddresses(postcode);
    if (!offered.some(row => row.uprn === uprn)) return [];
    // The current public widget requests the identifier alone. Appending
    // the former day count causes a 404 even on a property with dates.
    return bedfordDates(await readJson<BartecResponse>(BARTEC_API + '/' + uprn));
  },
};

export { GSS_CODE as BEDFORD_GSS_CODE };
