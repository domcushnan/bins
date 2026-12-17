/**
 * Reading Borough Council bin day adapter.
 * GSS: E06000038
 *
 * Public REST API on api.reading.gov.uk (no auth):
 *   1. /rbc/getaddresses/{postcode-no-space}
 *      → { Addresses: [{ AccountSiteUprn, SiteShortAddress }] }
 *   2. /rbc/mycollections/{uprn}
 *      → { Collections: [{ Date: "14/05/2026 00:00:00", Service }] }
 */

import type { BinAddress, BinCollection } from '../types';
import { jsonApiAdapter } from '../factories/json-api';
import { dedupeCollections } from '../parsing';

export const GSS_CODE = 'E06000038';

const API_BASE = 'https://api.reading.gov.uk';

interface ReadingAddress {
  AccountSiteUprn: string;
  SiteShortAddress: string;
}
interface ReadingAddressResponse { Addresses?: ReadingAddress[] }

interface ReadingCollection {
  Date: string;
  Service: string;
}
interface ReadingCollectionResponse { Collections?: ReadingCollection[] }

const SERVICE_TYPE: ReadonlyArray<readonly [RegExp, BinCollection['bin_type']]> = [
  [/food/i, 'food'],
  [/garden/i, 'garden'],
  [/recycl/i, 'recycling'],
  [/domestic|general|rubbish|residual/i, 'general'],
];

const SERVICE_COLOUR: ReadonlyArray<readonly [RegExp, string]> = [
  [/food/i, 'brown'],
  [/garden/i, 'green'],
  [/recycl/i, 'blue'],
  [/domestic|general|rubbish|residual/i, 'black'],
];

function inferType(s: string): BinCollection['bin_type'] {
  for (const [re, t] of SERVICE_TYPE) if (re.test(s)) return t;
  return 'other';
}
function inferColour(s: string): string {
  for (const [re, c] of SERVICE_COLOUR) if (re.test(s)) return c;
  return 'unknown';
}

/** "14/05/2026 00:00:00" → "2026-05-14" */
function parseReadingDate(raw: string): string | null {
  const m = raw.match(/^(\d{2})\/(\d{2})\/(\d{4})/);
  return m ? `${m[3]}-${m[2]}-${m[1]}` : null;
}

export const readingAdapter = jsonApiAdapter({
  gss_code: GSS_CODE,

  addressUrl: (postcode) =>
    `${API_BASE}/rbc/getaddresses/${encodeURIComponent(postcode.replace(/\s+/g, ''))}`,

  parseAddresses: (json, postcode): BinAddress[] => {
    const data = json as ReadingAddressResponse;
    if (!Array.isArray(data.Addresses)) return [];
    return data.Addresses
      .map(a => ({
        uprn: String(a.AccountSiteUprn),
        display: a.SiteShortAddress.trim(),
        postcode,
      }))
      .filter(a => a.uprn);
  },

  collectionUrl: (address) =>
    `${API_BASE}/rbc/mycollections/${encodeURIComponent(address.uprn)}`,

  parseCollections: (json): BinCollection[] => {
    const data = json as ReadingCollectionResponse;
    if (!Array.isArray(data.Collections)) return [];
    const out: BinCollection[] = [];
    for (const c of data.Collections) {
      const iso = parseReadingDate(c.Date);
      if (!iso) continue;
      const bin_type = inferType(c.Service);
      // Reading: food + recycling weekly, general + garden fortnightly.
      const frequency: BinCollection['frequency'] =
        (bin_type === 'food' || bin_type === 'recycling') ? 'weekly' : 'fortnightly';
      out.push({
        bin_type,
        date: iso,
        colour: inferColour(c.Service),
        frequency,
        notes: c.Service.replace(/\s+Collection Service$/i, '').trim(),
      });
    }
    return dedupeCollections(out).sort((a, b) => a.date.localeCompare(b.date));
  },

  requestInit: { headers: { 'Accept': 'application/json' } },
});

export { GSS_CODE as READING_GSS_CODE };
