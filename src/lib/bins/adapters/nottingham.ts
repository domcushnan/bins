/**
 * Nottingham City Council bin day adapter.
 * GSS: E06000018
 *
 *   Address: no public postcode→UPRN — placeholder A-UX.
 *   Collection: GET https://geoserver.nottinghamcity.gov.uk/bincollections2/
 *               api/collection/{uprn} → JSON with nextCollections[].
 */

import type { BinAdapter } from './base';
import type { BinAddress, BinCollection } from '../types';
import { jsonApiAdapter } from '../factories/json-api';

export const GSS_CODE = 'E06000018';

const GEOSERVER_BASE = 'https://geoserver.nottinghamcity.gov.uk/bincollections2/api/collection';
const UA = 'Mozilla/5.0 (compatible; BinDayBot/1.0)';

const TYPE_MAP: Array<[RegExp, BinCollection['bin_type']]> = [
  [/recycl/i, 'recycling'],
  [/garden|green\s*waste/i, 'garden'],
  [/food/i, 'food'],
  [/glass/i, 'glass'],
  [/clinical|medical/i, 'clinical'],
  [/waste|refuse|rubbish|residual|general|black|grey|gray/i, 'general'],
];

const COLOUR_MAP: Array<[RegExp, string]> = [
  [/recycl|blue/i, 'blue'],
  [/garden|green/i, 'green'],
  [/food|brown/i, 'brown'],
  [/black|waste|general/i, 'black'],
  [/grey|gray/i, 'grey'],
];

function inferBinType(t: string): BinCollection['bin_type'] {
  for (const [re, type] of TYPE_MAP) if (re.test(t)) return type;
  return 'other';
}
function inferColour(t: string): string {
  for (const [re, c] of COLOUR_MAP) if (re.test(t)) return c;
  return 'unknown';
}

interface GeoserverCollection { collectionType: string; collectionDate: string }
interface GeoserverResponse { nextCollections?: GeoserverCollection[] }

const collectionImpl = jsonApiAdapter({
  gss_code: GSS_CODE,

  addressUrl: () => GEOSERVER_BASE,
  parseAddresses: () => [],

  collectionUrl: (address) =>
    `${GEOSERVER_BASE}/${encodeURIComponent(address.uprn.trim())}`,
  collectionRequestInit: () => ({
    headers: { 'User-Agent': UA, 'Accept': 'application/json' },
  }),
  parseCollections: (json): BinCollection[] => {
    const data = json as GeoserverResponse;
    const out: BinCollection[] = [];
    const seen = new Set<string>();
    for (const col of data.nextCollections ?? []) {
      const isoDate = col.collectionDate?.slice(0, 10);
      if (!isoDate) continue;
      // Guard absurd dates (e.g. "2650-01-16" for inactive garden collections).
      const year = parseInt(isoDate.slice(0, 4), 10);
      if (year < 2020 || year > 2030) continue;

      const binType = inferBinType(col.collectionType);
      const key = `${isoDate}:${binType}`;
      if (seen.has(key)) continue;
      seen.add(key);

      out.push({
        bin_type: binType,
        date: isoDate,
        colour: inferColour(col.collectionType),
        frequency: 'weekly',
        notes: col.collectionType || undefined,
      });
    }
    return out;
  },
});

export const nottinghamAdapter: BinAdapter = {
  async lookupAddresses(postcode: string): Promise<BinAddress[]> {
    const pc = postcode.trim().toUpperCase().replace(/\s+/, ' ');
    return [{
      uprn: '',
      display: `${pc} — enter your UPRN (find at https://uprn.uk or from council tax bill)`,
      postcode: pc,
    }];
  },
  getCollections: collectionImpl.getCollections,
};

export { GSS_CODE as NOTTINGHAM_GSS_CODE };
