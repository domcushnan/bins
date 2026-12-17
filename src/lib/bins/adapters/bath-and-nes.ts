/**
 * Bath and North East Somerset Council bin day adapter.
 * GSS: E06000022
 *
 * Two public JSON endpoints on api.bathnes.gov.uk:
 *   1. /AddressesAPI/v2/search/{postcode}/20/true       → array of addresses
 *   2. /BinsAPI/v2/BartecFeaturesandSchedules/CollectionSummary/{uprn}
 *                                                       → array of collections
 */

import type { BinAddress, BinCollection } from '../types';
import { jsonApiAdapter } from '../factories/json-api';
import { dedupeCollections } from '../parsing';

export const GSS_CODE = 'E06000022';

const API_ROOT = 'https://api.bathnes.gov.uk/webapi/api';

interface BanesAddress {
  uprn: number;
  full_Address: string;
  postcode: string;
}

interface BanesFeature {
  featureDisplayName: string;
}

interface BanesCollectionEntry {
  featureType: string;          // "Recycling" | "Residual" | "Garden" | "Food" | ...
  nextCollectionDate: string;   // "2026-05-15T00:00:00"
  week: string;                 // "Weekly" | "A" | "B"
  features?: BanesFeature[];
}

// BANES returns canonical enum strings — exact-match map is safest.
const FEATURE_TYPE_MAP: Record<string, BinCollection['bin_type']> = {
  recycling: 'recycling',
  residual: 'general',
  garden: 'garden',
  food: 'food',
  glass: 'glass',
  clinical: 'clinical',
};

const COLOUR_PATTERNS: ReadonlyArray<readonly [RegExp, string]> = [
  [/food/i, 'brown'],
  [/garden/i, 'green'],
  [/glass/i, 'clear'],
  [/recycl/i, 'blue'],
  [/residual|refuse|rubbish/i, 'black'],
];

function inferBanesColour(featureType: string, featureNames: string): string {
  const text = `${featureType} ${featureNames}`;
  for (const [re, colour] of COLOUR_PATTERNS) if (re.test(text)) return colour;
  return 'unknown';
}

export const bathAndNesAdapter = jsonApiAdapter({
  gss_code: GSS_CODE,

  addressUrl: (postcode) =>
    `${API_ROOT}/AddressesAPI/v2/search/${encodeURIComponent(postcode.replace(/\s+/g, ''))}/20/true`,

  parseAddresses: (json, postcode): BinAddress[] => {
    if (!Array.isArray(json)) return [];
    return (json as BanesAddress[]).map(a => ({
      uprn: String(Math.round(a.uprn)),
      display: a.full_Address.trim(),
      postcode: a.postcode ?? postcode,
    }));
  },

  collectionUrl: (address) =>
    `${API_ROOT}/BinsAPI/v2/BartecFeaturesandSchedules/CollectionSummary/${encodeURIComponent(address.uprn)}`,

  parseCollections: (json): BinCollection[] => {
    if (!Array.isArray(json)) return [];
    const out: BinCollection[] = [];
    for (const entry of json as BanesCollectionEntry[]) {
      const iso = entry.nextCollectionDate?.slice(0, 10);
      if (!iso) continue;
      const featureNames = entry.features?.map(f => f.featureDisplayName).join(', ') ?? '';
      out.push({
        bin_type: FEATURE_TYPE_MAP[entry.featureType?.toLowerCase().trim() ?? ''] ?? 'other',
        date: iso,
        colour: inferBanesColour(entry.featureType, featureNames),
        frequency: (entry.week ?? '').toLowerCase() === 'weekly' ? 'weekly' : 'fortnightly',
        notes: featureNames || undefined,
      });
    }
    return dedupeCollections(out);
  },

  requestInit: {
    headers: { 'Accept': 'application/json', 'X-Requested-With': 'XMLHttpRequest' },
  },
});

export { GSS_CODE as BATH_AND_NES_GSS_CODE };
