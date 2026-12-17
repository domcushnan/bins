/**
 * Hull City Council bin day adapter.
 * GSS: E06000010
 *
 *   Address: no public postcode→UPRN — placeholder A-UX.
 *   Collection: GET /ajax/bin-collection?bindate={uprn}
 *               → [[{ uprn, next_collection_date, collection_type }]]
 */

import type { BinAdapter } from './base';
import type { BinAddress, BinCollection } from '../types';
import { jsonApiAdapter } from '../factories/json-api';

export const GSS_CODE = 'E06000010';

const API_URL = 'https://www.hull.gov.uk/ajax/bin-collection';
const SITE_URL = 'https://www.hull.gov.uk/bins-and-recycling/bin-collections/bin-collection-day-checker';

const BROWSER_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 ' +
  '(KHTML, like Gecko) Chrome/134.0.0.0 Safari/537.36';

interface HullCollectionRow {
  uprn?: string;
  next_collection_date?: string;
  collection_type?: string;
}

const BIN_TYPE_MAP: Array<[RegExp, BinCollection['bin_type']]> = [
  [/food/i, 'food'],
  [/recycl|blue/i, 'recycling'],
  [/garden|green\s*waste|brown/i, 'garden'],
  [/glass/i, 'glass'],
  [/clinical|medical/i, 'clinical'],
  [/general|refuse|residual|rubbish|black|grey|household/i, 'general'],
];

function inferBinType(t: string): BinCollection['bin_type'] {
  for (const [re, type] of BIN_TYPE_MAP) if (re.test(t)) return type;
  return 'other';
}
function inferColour(t: string): string {
  if (/black/i.test(t)) return 'black';
  if (/blue/i.test(t)) return 'blue';
  if (/green/i.test(t)) return 'green';
  if (/brown/i.test(t)) return 'brown';
  if (/grey|gray/i.test(t)) return 'grey';
  return 'unknown';
}

const collectionImpl = jsonApiAdapter({
  gss_code: GSS_CODE,

  addressUrl: () => API_URL,
  parseAddresses: () => [],

  collectionUrl: (address) =>
    `${API_URL}?bindate=${encodeURIComponent(address.uprn)}`,
  collectionRequestInit: () => ({
    headers: {
      'Accept': '*/*',
      'User-Agent': BROWSER_UA,
      'Referer': SITE_URL,
    },
  }),
  parseCollections: (json): BinCollection[] => {
    const raw = json as HullCollectionRow[][];
    const rows: HullCollectionRow[] = Array.isArray(raw?.[0]) ? raw[0] : [];
    if (rows.length === 0) return [];

    const today = new Date().toISOString().slice(0, 10);
    const out: BinCollection[] = [];
    const seen = new Set<string>();
    for (const row of rows) {
      const date = row.next_collection_date?.slice(0, 10);
      if (!date || date < today) continue;

      const rawType = String(row.collection_type ?? '');
      const key = `${date}:${rawType}`;
      if (seen.has(key)) continue;
      seen.add(key);

      out.push({
        bin_type: inferBinType(rawType),
        date,
        colour: inferColour(rawType),
        frequency: 'fortnightly',
        notes: rawType || undefined,
      });
    }
    out.sort((a, b) => a.date.localeCompare(b.date));
    return out;
  },
});

export const hullAdapter: BinAdapter = {
  async lookupAddresses(postcode: string): Promise<BinAddress[]> {
    const clean = postcode.trim().toUpperCase();
    return [{
      uprn: '',
      display: `${clean} — enter your UPRN (find it at findmyaddress.co.uk)`,
      postcode: clean,
    }];
  },
  getCollections: collectionImpl.getCollections,
};

export { GSS_CODE as HULL_GSS_CODE };
