/**
 * Middlesbrough Council bin day adapter.
 * GSS: E06000002
 *
 * Recollect EU API (api.eu.recollect.net):
 *   1. /areas/MiddlesbroughUK/services/50005/address-suggest?q={query}
 *      → [{ place_id | qualifier_id, name }]
 *   2. /places/{place_id}/services/50005/events?after=...&before=...
 *      → { events: [{ end_day, flags: [{ name }] }] }
 */

import type { BinAddress, BinCollection } from '../types';
import { jsonApiAdapter } from '../factories/json-api';

export const GSS_CODE = 'E06000002';

const AREA = 'MiddlesbroughUK';
const SERVICE_ID = 50005;
const SUGGEST_BASE = `https://api.eu.recollect.net/api/areas/${AREA}/services/${SERVICE_ID}`;

interface RecollectSuggestion {
  place_id?: string;
  qualifier_id?: string;
  name?: string;
}

interface RecollectFlag { name: string }
interface RecollectEvent { end_day: string; flags: RecollectFlag[] }
interface RecollectEventsResponse { events?: RecollectEvent[] }

const BIN_TYPE_PATTERNS: ReadonlyArray<readonly [RegExp, BinCollection['bin_type']]> = [
  [/food/i, 'food'],
  [/recycl/i, 'recycling'],
  [/garden|green\s*waste/i, 'garden'],
  [/glass/i, 'glass'],
  [/clinical|medical/i, 'clinical'],
  [/refuse|general|residual|rubbish|black|grey/i, 'general'],
];

const COLOUR_PATTERNS: ReadonlyArray<readonly [RegExp, string]> = [
  [/recycl/i, 'blue'],
  [/food/i, 'brown'],
  [/garden/i, 'brown'],
  [/glass/i, 'clear'],
  [/refuse|general|residual/i, 'grey'],
];

function inferBinType(text: string): BinCollection['bin_type'] {
  for (const [re, t] of BIN_TYPE_PATTERNS) if (re.test(text)) return t;
  return 'other';
}
function inferColour(text: string): string {
  for (const [re, c] of COLOUR_PATTERNS) if (re.test(text)) return c;
  return 'unknown';
}

function eventWindow(): { after: string; before: string } {
  const today = new Date();
  const before = new Date(today.getTime() + 56 * 86400000);
  return {
    after: today.toISOString().slice(0, 10),
    before: before.toISOString().slice(0, 10),
  };
}

export const middlesbroughAdapter = jsonApiAdapter({
  gss_code: GSS_CODE,

  addressUrl: (postcode) =>
    `${SUGGEST_BASE}/address-suggest?q=${encodeURIComponent(postcode)}&locale=en-GB&_=${Date.now()}`,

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
    const { after, before } = eventWindow();
    const params = new URLSearchParams({
      nomerge: '1',
      hide: 'reminder_only',
      after,
      before,
      locale: 'en-GB',
      include_message: 'email',
      _: String(Date.now()),
    });
    return `https://api.eu.recollect.net/api/places/${encodeURIComponent(address.uprn)}/services/${SERVICE_ID}/events?${params.toString()}`;
  },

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

export { GSS_CODE as MIDDLESBROUGH_GSS_CODE };
