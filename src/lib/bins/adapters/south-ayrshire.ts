/**
 * South Ayrshire Council bin day adapter.
 * GSS: S12000028
 *
 * sac-bins.co.uk Android-app backend.
 *
 *   Address: no public postcode→UPRN — placeholder (uprn = postcode for
 *            user to overwrite).
 *   Collection: GET /get_calendar.php?rn={uprn}&postcode=...&end_date=2099-01-01
 *               &device=undefined&OS=android&OS_ver=31&app_ver=35 → JSON array
 *               [{start, className, title?}]; className maps to bin colour/type.
 */

import type { BinAdapter } from './base';
import type { BinAddress, BinCollection } from '../types';
import { jsonApiAdapter } from '../factories/json-api';

export const GSS_CODE = 'S12000028';

const BASE_URL = 'https://www.sac-bins.co.uk/get_calendar.php';

interface SacBinsEntry {
  start: string;
  className: string;
  title?: string;
}

const CLASS_TO_BIN: Record<
  string,
  { bin_type: BinCollection['bin_type']; colour: string; frequency: BinCollection['frequency'] }
> = {
  blue:   { bin_type: 'recycling', colour: 'blue',   frequency: 'fortnightly' },
  green:  { bin_type: 'garden',    colour: 'green',  frequency: 'fortnightly' },
  grey:   { bin_type: 'general',   colour: 'grey',   frequency: 'fortnightly' },
  brown:  { bin_type: 'garden',    colour: 'brown',  frequency: 'fortnightly' },
  red:    { bin_type: 'food',      colour: 'red',    frequency: 'weekly' },
  purple: { bin_type: 'clinical',  colour: 'purple', frequency: 'monthly' },
};

function refineBinType(entry: SacBinsEntry): BinCollection['bin_type'] {
  const base = CLASS_TO_BIN[entry.className]?.bin_type ?? 'other';
  if (!entry.title) return base;
  const t = entry.title.toLowerCase();
  if (t.includes('food')) return 'food';
  if (t.includes('glass')) return 'glass';
  if (t.includes('garden') || t.includes('compost')) return 'garden';
  if (t.includes('recycl')) return 'recycling';
  if (t.includes('general') || t.includes('landfill') || t.includes('non-recycl')) return 'general';
  if (t.includes('clinical')) return 'clinical';
  return base;
}

const collectionImpl = jsonApiAdapter({
  gss_code: GSS_CODE,

  addressUrl: () => BASE_URL,
  parseAddresses: () => [],

  collectionUrl: (address) => {
    const params = new URLSearchParams({
      rn: address.uprn,
      postcode: (address.postcode ?? '').trim().toUpperCase(),
      end_date: '2099-01-01',
      device: 'undefined',
      OS: 'android',
      OS_ver: '31',
      app_ver: '35',
    });
    return `${BASE_URL}?${params}`;
  },
  collectionRequestInit: () => ({
    headers: {
      'User-Agent': 'okhttp/3.14.9',
      'Accept': 'application/json',
      'Connection': 'Keep-Alive',
    },
  }),
  parseCollections: (json): BinCollection[] => {
    if (!Array.isArray(json)) return [];
    const entries = json as SacBinsEntry[];
    const today = new Date().toISOString().slice(0, 10);
    const out: BinCollection[] = [];

    for (const entry of entries) {
      if (!entry.start || entry.start < today) continue;

      const mapped = CLASS_TO_BIN[entry.className];
      out.push({
        bin_type: refineBinType(entry),
        date: entry.start,
        colour: mapped?.colour ?? 'unknown',
        frequency: mapped?.frequency ?? 'unknown',
        notes: entry.title ?? entry.className,
      });
    }
    out.sort((a, b) => a.date.localeCompare(b.date));
    return out;
  },
});

export const southAyrshireAdapter: BinAdapter = {
  async lookupAddresses(postcode: string): Promise<BinAddress[]> {
    const q = postcode.trim().toUpperCase();
    return [{
      uprn: q,
      display: `Properties at ${q} (enter your UPRN as address)`,
      postcode: q,
    }];
  },
  getCollections: collectionImpl.getCollections,
};
