/**
 * London Borough of Barking and Dagenham bin day adapter.
 * GSS: E09000002
 *
 * Two Drupal REST endpoints on lbbd.gov.uk:
 *   1. /rest/bins/{postcode}  → { results: [{ id, postcode, address }] }
 *   2. /rest/bin/{id}         → { results: [{ bin_type, bin_name, nextcollection,
 *                                            futurecollections, ... }] }
 */

import type { BinAddress, BinCollection } from '../types';
import { jsonApiAdapter } from '../factories/json-api';
import { dedupeCollections, parseUkDate } from '../parsing';

export const GSS_CODE = 'E09000002';

const BASE_URL = 'https://www.lbbd.gov.uk';

interface AddressResult { id: string; postcode: string; address: string }
interface AddressResponse { results?: AddressResult[] }

interface BinResult {
  bin_type: string;
  bin_name: string;
  nextcollection: string;
  futurecollections?: string[];
}
interface BinResponse { results?: BinResult[] }

const BIN_TYPE_PATTERNS: ReadonlyArray<readonly [RegExp, BinCollection['bin_type']]> = [
  [/food|kitchen/i, 'food'],
  [/garden|green/i, 'garden'],
  [/glass/i, 'glass'],
  [/recycl|brown/i, 'recycling'],
  [/clinical|medical/i, 'clinical'],
  [/grey|gray|household|domestic|residual|general/i, 'general'],
];

const COLOUR_PATTERNS: ReadonlyArray<readonly [RegExp, string]> = [
  [/grey|gray|household/i, 'grey'],
  [/brown|recycl/i, 'brown'],
  [/green|garden/i, 'green'],
  [/blue/i, 'blue'],
  [/food|kitchen/i, 'brown'],
  [/glass/i, 'clear'],
  [/black/i, 'black'],
];

function inferType(text: string): BinCollection['bin_type'] {
  for (const [re, t] of BIN_TYPE_PATTERNS) if (re.test(text)) return t;
  return 'other';
}
function inferColour(text: string): string {
  for (const [re, c] of COLOUR_PATTERNS) if (re.test(text)) return c;
  return 'unknown';
}

export const barkingDagenhamAdapter = jsonApiAdapter({
  gss_code: GSS_CODE,

  addressUrl: (postcode) => `${BASE_URL}/rest/bins/${encodeURIComponent(postcode)}`,

  parseAddresses: (json, postcode): BinAddress[] => {
    const data = json as AddressResponse;
    if (!Array.isArray(data.results)) return [];
    return data.results
      .filter(r => r.id && r.address)
      .map(r => ({ uprn: String(r.id), display: r.address.trim(), postcode }));
  },

  collectionUrl: (address) => `${BASE_URL}/rest/bin/${encodeURIComponent(address.uprn)}`,

  parseCollections: (json): BinCollection[] => {
    const data = json as BinResponse;
    if (!Array.isArray(data.results) || data.results.length === 0) return [];

    const today = new Date().toISOString().slice(0, 10);
    const cutoff = new Date();
    cutoff.setDate(cutoff.getDate() + 56);
    const cutoffStr = cutoff.toISOString().slice(0, 10);

    const out: BinCollection[] = [];
    for (const bin of data.results) {
      const label = `${bin.bin_type} ${bin.bin_name}`;
      const bin_type = inferType(label);
      const colour = inferColour(label);

      const allDates: string[] = [];
      const nextIso = parseUkDate(bin.nextcollection);
      if (nextIso && nextIso >= today && nextIso <= cutoffStr) allDates.push(nextIso);
      for (const future of bin.futurecollections ?? []) {
        const iso = parseUkDate(future);
        if (iso && iso >= today && iso <= cutoffStr && !allDates.includes(iso)) allDates.push(iso);
      }
      allDates.sort();

      let frequency: BinCollection['frequency'] = 'unknown';
      if (allDates.length >= 2) {
        const gap = Math.round(
          (new Date(allDates[1]).getTime() - new Date(allDates[0]).getTime()) / 86400000,
        );
        frequency =
          gap <= 8 ? 'weekly' :
          gap <= 16 ? 'fortnightly' :
          gap <= 35 ? 'monthly' : 'unknown';
      }

      for (const date of allDates) out.push({ bin_type, date, colour, frequency });
    }
    return dedupeCollections(out);
  },

  requestInit: { headers: { 'Accept': 'application/json' } },
});

export { GSS_CODE as BARKING_DAGENHAM_GSS_CODE };
