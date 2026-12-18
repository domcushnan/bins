/**
 * East Riding of Yorkshire Council bin day adapter.
 * GSS: E06000011
 *
 * Single public REST endpoint that returns BOTH address and collection
 * data in one response, keyed by postcode:
 *   GET /api/RecyclingData/CollectionsData?APIKey=...&Licensee=...&Postcode={pc}
 *   → { dataReturned: [{ Address, UPRN, BlueDate, GreenDate, BrownDate, PostCode }] }
 *
 * Bin colour scheme:
 *   BlueDate  → recycling (blue bin)
 *   GreenDate → general waste (green wheelie bin) — yes, green = general here
 *   BrownDate → garden + food (brown bin)
 *
 * Wired to jsonApiAdapter by calling the same endpoint twice (once for
 * addresses, once for the specific UPRN's collections). Matches the
 * existing adapter's behaviour — both code paths previously called
 * fetchEntries() anyway.
 */

import type { BinAddress, BinCollection } from '../types';
import {collectionDateKey,londonDateKey} from '../collection-time';
import { jsonApiAdapter } from '../factories/json-api';

const GSS_CODE = 'E06000011';

const API_BASE = 'https://wasterecyclingapi.eastriding.gov.uk';
// Key used by the council's own bin-date page; supply it as EAST_RIDING_API_KEY.
function apiKey(): string {
  const key = process.env.EAST_RIDING_API_KEY;
  if (!key) throw new Error('East Riding adapter not configured (EAST_RIDING_API_KEY)');
  return key;
}
const LICENSEE = 'BinCollectionWebTeam';
const REFERER = 'https://www.eastriding.gov.uk/environment/bins-rubbish-recycling/bins-and-collections/bin-collection-dates/';

interface EastRidingEntry {
  Address: string;
  UPRN: string;
  BlueDate: string;
  GreenDate: string;
  BrownDate: string;
  PostCode: string;
}

interface EastRidingResponse {
  dataRetrieved?: boolean;
  dataReturned?: EastRidingEntry[];
}

function buildUrl(postcode: string): string {
  const pc = postcode.trim().toUpperCase().replace(/\s+/g, '');
  return (
    `${API_BASE}/api/RecyclingData/CollectionsData` +
    `?APIKey=${apiKey()}&Licensee=${LICENSEE}&Postcode=${encodeURIComponent(pc)}`
  );
}

function samePostcode(a:string,b:string){
  return a.replace(/\s/g,'').toUpperCase()===b.replace(/\s/g,'').toUpperCase();
}

export const eastRidingAdapter = jsonApiAdapter({
  gss_code: GSS_CODE,

  addressUrl: (postcode) => buildUrl(postcode),

  parseAddresses: (json, postcode): BinAddress[] => {
    const data = json as EastRidingResponse;
    if (!Array.isArray(data.dataReturned)) return [];
    return data.dataReturned
      .filter(e => e.UPRN && e.Address && (!e.PostCode || samePostcode(e.PostCode,postcode)))
      .map(e => ({
        uprn: String(e.UPRN).trim(),
        display: e.Address.trim(),
        postcode: e.PostCode?.trim() || postcode,
      }));
  },

  // Same endpoint — re-query by the address's postcode and then filter to its UPRN.
  collectionUrl: (address) => buildUrl(address.postcode),

  parseCollections: (json, address): BinCollection[] => {
    const data = json as EastRidingResponse;
    if (!Array.isArray(data.dataReturned)) return [];
    const matches=data.dataReturned.filter(e=>e.UPRN && String(e.UPRN).trim()===address.uprn &&
      (!e.PostCode || samePostcode(e.PostCode,address.postcode)));
    if(matches.length!==1) return [];
    const entry=matches[0];

    const today = londonDateKey(new Date());
    const slots: Array<{ dateStr: string; bin_type: BinCollection['bin_type']; colour: string; label: string }> = [
      { dateStr: entry.BlueDate,  bin_type: 'recycling', colour: 'blue',  label: 'Recycling (blue bin)' },
      { dateStr: entry.GreenDate, bin_type: 'general',   colour: 'green', label: 'General waste (green bin)' },
      { dateStr: entry.BrownDate, bin_type: 'garden',    colour: 'brown', label: 'Garden/food waste (brown bin)' },
    ];

    const out: BinCollection[] = [];
    for (const slot of slots) {
      if (!slot.dateStr) continue;
      const iso = slot.dateStr.slice(0, 10);
      if (!collectionDateKey(iso) || iso < today) continue;
      out.push({
        bin_type: slot.bin_type,
        date: iso,
        colour: slot.colour,
        frequency: 'unknown', dateSource:'council',
        notes: slot.label,
      });
    }
    return out;
  },

  requestInit: { headers: { 'Accept': 'application/json, */*', 'Referer': REFERER } },
});

export { GSS_CODE as EAST_RIDING_GSS_CODE };
