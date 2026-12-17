/**
 * Rotherham Metropolitan Borough Council bin day adapter.
 * GSS: E08000018
 *
 * Imactivate shared bins API at bins.azurewebsites.net:
 *   1. /api/getaddress?postcode={pc}&localauthority=Rotherham
 *      → [{ PremiseID, Address1, Street, ... }]   (PremiseID stored as uprn)
 *   2. /api/getcollections?premisesid={id}&localauthority=Rotherham
 *      → [{ PremiseID, BinType, CollectionDate }] (already YYYY-MM-DD)
 */

import type { BinAddress, BinCollection } from '../types';
import { jsonApiAdapter } from '../factories/json-api';
import { dedupeCollections } from '../parsing';

export const GSS_CODE = 'E08000018';

const BINS_API = 'https://bins.azurewebsites.net/api';

// Council-specific patterns: Pink lid = recycling, etc.
const BIN_TYPE_PATTERNS: ReadonlyArray<readonly [RegExp, BinCollection['bin_type']]> = [
  [/food/i, 'food'],
  [/garden|green/i, 'garden'],
  [/glass/i, 'glass'],
  [/clinical|medical/i, 'clinical'],
  [/pink|recycl|blue/i, 'recycling'],
  [/general|black|grey|refuse|household/i, 'general'],
];

const COLOUR_PATTERNS: ReadonlyArray<readonly [RegExp, string]> = [
  [/black/i, 'black'],
  [/brown/i, 'brown'],
  [/pink/i, 'grey'],   // grey bin, pink lid
  [/green/i, 'green'],
  [/blue/i, 'blue'],
  [/grey|gray/i, 'grey'],
];

function inferBinType(label: string): BinCollection['bin_type'] {
  for (const [re, t] of BIN_TYPE_PATTERNS) if (re.test(label)) return t;
  return 'other';
}

function inferColour(label: string, bin_type: BinCollection['bin_type']): string {
  for (const [re, c] of COLOUR_PATTERNS) if (re.test(label)) return c;
  switch (bin_type) {
    case 'general':   return 'black';
    case 'garden':    return 'green';
    case 'recycling': return 'grey';
    case 'food':      return 'green';
    default:          return 'unknown';
  }
}

interface RotherhamAddress {
  PremiseID: number;
  Address1: string;
  Street?: string;
  Locality?: string;
  Town?: string;
  Postcode?: string;
}

interface RotherhamCollection {
  BinType: string;
  CollectionDate: string;
}

export const rotherhamAdapter = jsonApiAdapter({
  gss_code: GSS_CODE,

  addressUrl: (postcode) =>
    `${BINS_API}/getaddress?postcode=${encodeURIComponent(postcode)}&localauthority=Rotherham`,

  parseAddresses: (json, postcode): BinAddress[] => {
    if (!Array.isArray(json)) return [];
    return (json as RotherhamAddress[])
      .filter(a => a.PremiseID)
      .map(a => ({
        uprn: String(a.PremiseID),
        display: [a.Address1, a.Street, a.Locality, a.Town, a.Postcode ?? postcode]
          .filter(Boolean).join(', '),
        postcode,
      }));
  },

  collectionUrl: (address) =>
    `${BINS_API}/getcollections?premisesid=${encodeURIComponent(address.uprn)}&localauthority=Rotherham`,

  parseCollections: (json): BinCollection[] => {
    if (!Array.isArray(json)) return [];
    const out: BinCollection[] = [];
    for (const row of json as RotherhamCollection[]) {
      if (!row.CollectionDate || !row.BinType) continue;
      if (!/^\d{4}-\d{2}-\d{2}$/.test(row.CollectionDate)) continue;
      const bin_type = inferBinType(row.BinType);
      out.push({
        bin_type,
        date: row.CollectionDate,
        colour: inferColour(row.BinType, bin_type),
        frequency: 'fortnightly',
      });
    }
    return dedupeCollections(out);
  },

  requestInit: { headers: { 'Accept': 'application/json' } },
});

export { GSS_CODE as ROTHERHAM_GSS_CODE };
