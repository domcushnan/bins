/**
 * Redcar and Cleveland Borough Council bin day adapter.
 * GSS: E06000003
 *
 * Recollect EU widget (area: RedcarandClevelandUK, service_id: 50006).
 * Same direct-suggest shape as Middlesbrough (no qualifier indirection),
 * but with a "no results" guidance fallback for postcode-only queries.
 *
 *   Address: GET /areas/{AREA}/services/{SERVICE_ID}/address-suggest?q=…
 *   Collection: GET /places/{place_id}/services/{SERVICE_ID}/events?after&before
 */

import type { BinAdapter } from './base';
import type { BinAddress, BinCollection } from '../types';
import { jsonApiAdapter } from '../factories/json-api';

export const GSS_CODE = 'E06000003';

const AREA = 'RedcarandClevelandUK';
const SERVICE_ID = 50006;
const SUGGEST_BASE = `https://api.eu.recollect.net/api/areas/${AREA}/services/${SERVICE_ID}`;

const BROWSER_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 ' +
  '(KHTML, like Gecko) Chrome/134.0.0.0 Safari/537.36';

interface RecollectSuggestion {
  place_id?: string;
  qualifier_id?: string;
  name?: string;
  type?: string;
}

interface RecollectFlag { name: string }
interface RecollectEvent { end_day: string; flags: RecollectFlag[] }
interface RecollectEventsResponse { events?: RecollectEvent[] }

const BIN_TYPE_MAP: Array<[RegExp, BinCollection['bin_type']]> = [
  [/food/i, 'food'],
  [/recycl/i, 'recycling'],
  [/garden|green\s*waste/i, 'garden'],
  [/glass/i, 'glass'],
  [/clinical|medical/i, 'clinical'],
  [/refuse|general|residual|rubbish|black|grey/i, 'general'],
];

const COLOUR_MAP: Array<[RegExp, string]> = [
  [/recycl/i, 'blue'],
  [/food/i, 'brown'],
  [/garden/i, 'brown'],
  [/glass/i, 'clear'],
  [/refuse|general|residual/i, 'grey'],
];

function inferBinType(t: string): BinCollection['bin_type'] {
  for (const [re, type] of BIN_TYPE_MAP) if (re.test(t)) return type;
  return 'other';
}
function inferColour(t: string): string {
  for (const [re, c] of COLOUR_MAP) if (re.test(t)) return c;
  return 'unknown';
}

const impl = jsonApiAdapter({
  gss_code: GSS_CODE,

  addressUrl: (postcode) =>
    `${SUGGEST_BASE}/address-suggest?q=${encodeURIComponent(postcode)}&locale=en-GB&_=${Date.now()}`,
  addressRequestInit: () => ({ headers: { 'User-Agent': BROWSER_UA } }),
  parseAddresses: (json, postcode): BinAddress[] => {
    if (!Array.isArray(json)) return [];
    const out: BinAddress[] = [];
    for (const s of json as RecollectSuggestion[]) {
      const placeId = s.place_id ?? s.qualifier_id;
      if (!placeId || !s.name) continue;
      out.push({ uprn: placeId, display: s.name, postcode });
    }
    return out;
  },

  collectionUrl: (address) => {
    const today = new Date();
    const after = today.toISOString().slice(0, 10);
    const before = new Date(today.getTime() + 56 * 86400000).toISOString().slice(0, 10);
    const params = new URLSearchParams({
      nomerge: '1',
      hide: 'reminder_only',
      after,
      before,
      locale: 'en-GB',
      include_message: 'email',
      _: String(Date.now()),
    });
    return `https://api.eu.recollect.net/api/places/${encodeURIComponent(address.uprn)}/services/${SERVICE_ID}/events?${params}`;
  },
  collectionRequestInit: () => ({ headers: { 'User-Agent': BROWSER_UA } }),
  parseCollections: (json): BinCollection[] => {
    const data = json as RecollectEventsResponse;
    const today = new Date().toISOString().slice(0, 10);
    const out: BinCollection[] = [];
    const seen = new Set<string>();
    for (const event of data.events ?? []) {
      const iso = event.end_day?.slice(0, 10);
      if (!iso || iso < today) continue;
      for (const flag of event.flags ?? []) {
        const name = flag.name ?? '';
        const key = `${iso}:${name}`;
        if (seen.has(key)) continue;
        seen.add(key);
        out.push({
          bin_type: inferBinType(name),
          date: iso,
          colour: inferColour(name),
          frequency: 'fortnightly',
          notes: name,
        });
      }
    }
    return out;
  },
});

export const redcarClevelandAdapter: BinAdapter = {
  async lookupAddresses(postcode: string, detail?: string): Promise<BinAddress[]> {
    const pc = postcode.trim().toUpperCase();
    if (detail) {
      const matches = await impl.lookupAddresses(detail + ' ' + pc);
      return matches.map(row => ({ ...row, postcode: pc }));
    }
    const results = await impl.lookupAddresses(pc);
    if (results.length > 0) return results;
    return [{
      uprn: '',
      display: `${pc} — no addresses found. Try entering house number + postcode (e.g. "1 ${pc}")`,
      postcode: pc,
    }];
  },
  async getCollections(address: BinAddress): Promise<BinCollection[]> {
    if (!address.uprn?.trim()) return [];
    return impl.getCollections(address);
  },
};

export { GSS_CODE as REDCAR_CLEVELAND_GSS_CODE };
