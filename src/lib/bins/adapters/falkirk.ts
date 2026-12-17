/**
 * Falkirk Council bin day adapter.
 * GSS: S12000014
 *
 * Two JSON endpoints on recycling.falkirk.gov.uk (no auth):
 *   1. /osg/search/{query} → [{ uprn, address, postcode }]
 *   2. /api/collections/{uprn} → 302 → Azure Blob JSON:
 *      { collections: [{ type, dates: ["YYYY-MM-DD"] }] }
 */

import type { BinAddress, BinCollection } from '../types';
import { jsonApiAdapter } from '../factories/json-api';

export const GSS_CODE = 'S12000014';

const BASE_URL = 'https://recycling.falkirk.gov.uk';

// Council-specific bin-name idioms; shared inferBinType doesn't know
// Falkirk's "Black Box" (recycling) or "Burgundy" (clinical).
const TYPE_PATTERNS: ReadonlyArray<readonly [RegExp, BinCollection['bin_type']]> = [
  [/food/i, 'food'],
  [/green\s*bin|brown\s*bin|garden/i, 'garden'],
  [/glass/i, 'glass'],
  [/blue\s*bin|black\s*box|recycl/i, 'recycling'],
  [/burgundy|clinical|medical/i, 'other'],
  [/grey\s*bin|general|residual|black\s*bag/i, 'general'],
];

const COLOUR_PATTERNS: ReadonlyArray<readonly [RegExp, string]> = [
  [/food/i, 'green'],
  [/green\s*bin/i, 'green'],
  [/brown\s*bin/i, 'brown'],
  [/blue\s*bin/i, 'blue'],
  [/black\s*box/i, 'black'],
  [/grey\s*bin/i, 'grey'],
  [/burgundy/i, 'burgundy'],
  [/glass|garden/i, 'green'],
];

function inferType(name: string): BinCollection['bin_type'] {
  for (const [re, t] of TYPE_PATTERNS) if (re.test(name)) return t;
  return 'other';
}
function inferColour(name: string): string {
  for (const [re, c] of COLOUR_PATTERNS) if (re.test(name)) return c;
  return 'unknown';
}

interface SearchResult { uprn: string; address: string; postcode: string }
interface FalkirkCollection { type: string; dates: string[] }
interface FalkirkSchedule { collections?: FalkirkCollection[] }

export const falkirkAdapter = jsonApiAdapter({
  gss_code: GSS_CODE,

  addressUrl: (postcode) => `${BASE_URL}/osg/search/${encodeURIComponent(postcode)}`,
  parseAddresses: (json, postcode): BinAddress[] => {
    if (!Array.isArray(json)) return [];
    return (json as SearchResult[]).map(r => ({
      uprn: r.uprn,
      display: r.address,
      postcode: r.postcode ?? postcode,
    }));
  },

  collectionUrl: (address) => `${BASE_URL}/api/collections/${encodeURIComponent(address.uprn)}`,
  parseCollections: (json): BinCollection[] => {
    const data = json as FalkirkSchedule;
    if (!Array.isArray(data.collections)) return [];

    const out: BinCollection[] = [];
    for (const col of data.collections) {
      const bin_type = inferType(col.type);
      const colour = inferColour(col.type);
      const frequency: BinCollection['frequency'] =
        bin_type === 'general' ? 'fortnightly' : 'weekly';
      for (const date of col.dates ?? []) {
        if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) continue;
        out.push({ bin_type, date, colour, frequency, notes: col.type || undefined });
      }
    }
    return out;
  },

  requestInit: {
    headers: { 'Accept': 'application/json, text/plain, */*', 'Referer': `${BASE_URL}/` },
  },
});

export { GSS_CODE as FALKIRK_GSS_CODE };
