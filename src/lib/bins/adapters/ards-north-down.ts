/**
 * Ards and North Down Borough Council bin day adapter.
 * GSS: N09000011
 *
 * Two public REST endpoints on the ardsandnorthdownbincalendar Azure
 * Web App (no auth):
 *   1. /api/addresses/{postcode-no-space}
 *      → { addresses: [{ uprn, addressText }] }
 *   2. /api/collectiondates/{uprn}
 *      → { lastWeek, thisWeek, nextWeek: [{ date, bins: [{ name, colour }] }] }
 *
 * Note: dropped the rarely-fired /api/calendarhtml/{uprn} fallback path
 * (only used when the 3-week window contains no scheduled collections).
 * Revive from git history if "no collections" reports become common.
 */

import type { BinAddress, BinCollection } from '../types';
import { jsonApiAdapter } from '../factories/json-api';

export const GSS_CODE = 'N09000011';

const API_BASE = 'https://ardsandnorthdownbincalendar.azurewebsites.net/api';

interface ArdsAddress { uprn: string; addressText: string }
interface ArdsAddressResponse { addresses?: ArdsAddress[] }

interface ArdsBin { name: string; colour?: string; colourLabel?: string }
interface ArdsDay { date: string; bins?: ArdsBin[] }
interface ArdsCollectionResponse {
  lastWeek?: ArdsDay[];
  thisWeek?: ArdsDay[];
  nextWeek?: ArdsDay[];
}

function inferBinType(name: string, colour: string): BinCollection['bin_type'] {
  const t = `${name} ${colour}`.toLowerCase();
  if (/food/.test(t)) return 'food';
  if (/garden|green.*waste/.test(t)) return 'garden';
  if (/glass/.test(t)) return 'glass';
  if (/recycl|blue/.test(t)) return 'recycling';
  if (/general|grey|gray|refuse|black/.test(t)) return 'general';
  return 'other';
}

function normaliseColour(raw: string): string {
  const c = raw.toLowerCase();
  if (['blue', 'green', 'brown', 'black', 'grey', 'red', 'yellow', 'purple'].includes(c)) return c;
  if (c === 'gray') return 'grey';
  return 'unknown';
}

export const ardsNorthDownAdapter = jsonApiAdapter({
  gss_code: GSS_CODE,

  // API requires postcode WITHOUT spaces (e.g. ZZ11ZZ not ZZ1 1ZZ).
  addressUrl: (postcode) =>
    `${API_BASE}/addresses/${encodeURIComponent(postcode.replace(/\s+/g, ''))}`,

  parseAddresses: (json, postcode): BinAddress[] => {
    const data = json as ArdsAddressResponse;
    if (!Array.isArray(data.addresses)) return [];
    return data.addresses.map(a => ({
      uprn: a.uprn,
      display: a.addressText,
      postcode,
    }));
  },

  collectionUrl: (address) =>
    `${API_BASE}/collectiondates/${encodeURIComponent(address.uprn)}`,

  parseCollections: (json): BinCollection[] => {
    const data = json as ArdsCollectionResponse;
    const allDays = [
      ...(data.lastWeek ?? []),
      ...(data.thisWeek ?? []),
      ...(data.nextWeek ?? []),
    ];

    const out: BinCollection[] = [];
    const seen = new Set<string>();

    for (const day of allDays) {
      const iso = day.date?.slice(0, 10);
      if (!iso || !/^\d{4}-\d{2}-\d{2}$/.test(iso)) continue;

      for (const bin of day.bins ?? []) {
        const colour = bin.colour ?? bin.colourLabel ?? '';
        const bin_type = inferBinType(bin.name, colour);
        const key = `${iso}:${bin_type}`;
        if (seen.has(key)) continue;
        seen.add(key);
        out.push({
          bin_type,
          date: iso,
          colour: normaliseColour(colour),
          frequency: 'fortnightly',
          notes: bin.name,
        });
      }
    }

    return out.sort((a, b) => a.date.localeCompare(b.date));
  },

  requestInit: {
    headers: { 'Accept': 'application/json', 'Referer': 'https://ardsandnorthdownbincalendar.azurewebsites.net/' },
  },
});

export { GSS_CODE as ARDS_NORTH_DOWN_GSS_CODE };
