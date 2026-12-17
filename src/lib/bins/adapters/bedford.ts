/**
 * Bedford Borough Council bin day adapter.
 * GSS: E06000055
 *
 * Two public JSON APIs on Azure:
 *   1. /api/addresssearch/bypostcode?Postcode={pc}&Language=ENG
 *      → { data: [{ uprn, addressLine1..3, town, postcode }], isValid }
 *   2. /api/bincollections/residential/getbyuprn/{uprn}/35
 *      → { BinCollections: [[{ BinType, FeatureType, JobScheduledStart }]] }
 *      Note: BinCollections is an array of arrays.
 */

import type { BinAddress, BinCollection } from '../types';
import { jsonApiAdapter } from '../factories/json-api';
import { dedupeCollections } from '../parsing';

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

export const bedfordAdapter = jsonApiAdapter({
  gss_code: GSS_CODE,

  addressUrl: (postcode) =>
    `${ADDRESS_API}?Postcode=${encodeURIComponent(postcode.replace(/\s+/g, ''))}&Language=ENG`,

  parseAddresses: (json, postcode): BinAddress[] => {
    const data = json as BedfordAddressResponse;
    if (!data.isValid || !Array.isArray(data.data)) return [];
    return data.data
      .map(a => ({
        uprn: String(a.uprn),
        display: [a.addressLine1, a.addressLine2, a.addressLine3, a.town]
          .filter(Boolean).join(', ').trim(),
        postcode: a.postcode ?? postcode,
      }))
      .filter(a => a.uprn && a.display);
  },

  collectionUrl: (address) =>
    `${BARTEC_API}/${encodeURIComponent(String(address.uprn).replace(/\D/g, ''))}/35`,

  parseCollections: (json): BinCollection[] => {
    const data = json as BartecResponse;
    const groups = data.BinCollections;
    if (!Array.isArray(groups)) return [];

    const today = new Date().toISOString().slice(0, 10);
    const cutoff = new Date();
    cutoff.setDate(cutoff.getDate() + 56);
    const cutoffStr = cutoff.toISOString().slice(0, 10);

    const out: BinCollection[] = [];
    for (const group of groups) {
      if (!Array.isArray(group)) continue;
      for (const entry of group) {
        const iso = entry.JobScheduledStart?.slice(0, 10);
        if (!iso || iso < today || iso > cutoffStr) continue;

        const label = entry.BinType ?? entry.FeatureType ?? '';
        out.push({
          bin_type: inferBinType(label),
          date: iso,
          colour: inferColour(entry.FeatureType ?? label),
          frequency: /caddy|food/i.test(label) ? 'weekly' : 'fortnightly',
          notes: label || undefined,
        });
      }
    }
    return dedupeCollections(out);
  },

  requestInit: {
    headers: { 'Accept': 'application/json', 'Referer': 'https://www.bedford.gov.uk/' },
  },
});

export { GSS_CODE as BEDFORD_GSS_CODE };
