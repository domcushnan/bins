/**
 * Medway Council bin day adapter.
 * GSS: E06000035
 *
 * Two public REST APIs on api.medway.gov.uk:
 *   1. /api/addressing/getaddresses/{postcode}
 *      → [{ uprn, addressText, postcode }]
 *   2. /api/waste/getwasteday/{uprn}
 *      → { day, nextCollection } — all bins collected same day
 */

import type { BinAddress, BinCollection } from '../types';
import { jsonApiAdapter } from '../factories/json-api';

export const GSS_CODE = 'E06000035';

const ADDRESS_API = 'https://api.medway.gov.uk/api/addressing/getaddresses';
const WASTE_API = 'https://api.medway.gov.uk/api/waste/getwasteday';
const REFERER = 'https://www.medway.gov.uk/homepage/45/check_collection_day';

interface MedwayAddress {
  uprn: number;
  addressText: string;
  postcode: string;
}

interface MedwayWasteResponse {
  day: string;
  nextCollection: string; // ISO datetime
}

export const medwayAdapter = jsonApiAdapter({
  gss_code: GSS_CODE,

  addressUrl: (postcode) => `${ADDRESS_API}/${encodeURIComponent(postcode)}`,

  parseAddresses: (json, postcode): BinAddress[] => {
    if (!Array.isArray(json)) return [];
    return (json as MedwayAddress[])
      .filter(a => a.uprn && a.addressText)
      .map(a => ({
        uprn: String(a.uprn),
        display: a.addressText.trim(),
        postcode: a.postcode?.trim() || postcode,
      }));
  },

  collectionUrl: (address) => `${WASTE_API}/${encodeURIComponent(address.uprn)}`,

  parseCollections: (json): BinCollection[] => {
    const data = json as MedwayWasteResponse;
    if (!data?.nextCollection) return [];
    const iso = data.nextCollection.slice(0, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(iso)) return [];
    if (iso < new Date().toISOString().slice(0, 10)) return [];

    // Medway collects all bins on the same day.
    const notes = `${data.day} collection`;
    return [
      { bin_type: 'general',   date: iso, colour: 'black', frequency: 'weekly', notes },
      { bin_type: 'recycling', date: iso, colour: 'blue',  frequency: 'weekly', notes },
      { bin_type: 'food',      date: iso, colour: 'brown', frequency: 'weekly', notes },
    ];
  },

  requestInit: { headers: { 'Accept': 'application/json', 'Referer': REFERER } },
});

export { GSS_CODE as MEDWAY_GSS_CODE };
