/**
 * City of York Council bin day adapter.
 * GSS: E06000014
 *
 * Two public JSON APIs (no auth):
 *   1. addresses.york.gov.uk/api/address/lookupbypostcode/{pc}
 *      → [{ uprn, shortAddress, postcode }]
 *   2. waste-api.york.gov.uk/api/Collections/GetBinCollectionDataForUprn/{uprn}
 *      → { services: [{ service, nextCollection, frequency, binDescription }] }
 */

import type { BinAddress, BinCollection } from '../types';
import { jsonApiAdapter } from '../factories/json-api';

export const GSS_CODE = 'E06000014';

const ADDRESS_API = 'https://addresses.york.gov.uk/api/address/lookupbypostcode';
const COLLECTIONS_API = 'https://waste-api.york.gov.uk/api/Collections/GetBinCollectionDataForUprn';

interface YorkAddressEntry {
  uprn?: string | number;
  shortAddress?: string;
  address?: string;
  displayText?: string;
  name?: string;
}

interface YorkServiceEntry {
  service: string;
  nextCollection: string;
  frequency?: string;
  binDescription?: string;
}

interface YorkCollectionsResponse {
  services?: YorkServiceEntry[];
}

const BIN_TYPE_PATTERNS: ReadonlyArray<readonly [RegExp, BinCollection['bin_type']]> = [
  [/food/i, 'food'],
  [/garden/i, 'garden'],
  [/glass/i, 'glass'],
  [/recycl/i, 'recycling'],
  [/refuse|rubbish/i, 'general'],
];

function inferBinType(s: string): BinCollection['bin_type'] {
  for (const [re, t] of BIN_TYPE_PATTERNS) if (re.test(s)) return t;
  return 'other';
}

function inferColour(bin_type: BinCollection['bin_type'], binDesc: string): string {
  if (/grey/i.test(binDesc)) return 'grey';
  if (/black/i.test(binDesc)) return 'black';
  if (/blue/i.test(binDesc)) return 'blue';
  if (/green/i.test(binDesc)) return 'green';
  if (/brown/i.test(binDesc)) return 'brown';
  switch (bin_type) {
    case 'general': return 'grey';
    case 'recycling': return 'blue';
    case 'garden': return 'brown';
    case 'food': return 'green';
    default: return 'unknown';
  }
}

function parseFrequency(freq: string): BinCollection['frequency'] {
  if (/fortnightly|alternate|every.*(2|two)/i.test(freq)) return 'fortnightly';
  if (/monthly/i.test(freq)) return 'monthly';
  if (/weekly|every.*week/i.test(freq)) return 'weekly';
  return 'unknown';
}

export const yorkAdapter = jsonApiAdapter({
  gss_code: GSS_CODE,

  addressUrl: (postcode) => `${ADDRESS_API}/${encodeURIComponent(postcode)}`,

  parseAddresses: (json, postcode): BinAddress[] => {
    if (!Array.isArray(json)) return [];
    return (json as YorkAddressEntry[])
      .filter(a => a.uprn)
      .map(a => ({
        uprn: String(a.uprn),
        display: String(
          a.shortAddress ?? a.address ?? a.displayText ?? a.name ?? `UPRN ${a.uprn}`,
        ).trim(),
        postcode,
      }))
      .filter(a => a.uprn && a.display);
  },

  collectionUrl: (address) => `${COLLECTIONS_API}/${encodeURIComponent(address.uprn)}`,

  parseCollections: (json): BinCollection[] => {
    const data = json as YorkCollectionsResponse;
    if (!Array.isArray(data?.services)) return [];

    const out: BinCollection[] = [];
    for (const svc of data.services) {
      if (!svc.nextCollection) continue;
      const iso = svc.nextCollection.slice(0, 10);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(iso)) continue;
      const bin_type = inferBinType(svc.service);
      out.push({
        bin_type,
        date: iso,
        colour: inferColour(bin_type, svc.binDescription ?? ''),
        frequency: parseFrequency(svc.frequency ?? ''),
      });
    }
    return out;
  },

  requestInit: { headers: { 'Accept': 'application/json, */*' } },
});

export { GSS_CODE as YORK_GSS_CODE };
