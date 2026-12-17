/**
 * Caerphilly County Borough Council bin day adapter.
 * GSS: W06000018
 *
 * Recollect EU widget with two wrinkles vs the _recollect helper:
 *   1. address-suggest path includes the numeric service id
 *      (/services/{SERVICE_ID}/address-suggest), not the generic /waste/.
 *   2. All requests route through the council-proxy Supabase edge function
 *      because api.eu.recollect.net 403s Vercel egress IPs (Deno Deploy
 *      IPs pass).
 *   3. Frequency is inferred from the zone name embedded in the events
 *      response (e.g. "cr5 fri wkly foo" → weekly food).
 *
 * Wired via jsonApiAdapter's `fetcher` hook to route through the proxy.
 *
 * Flow:
 *   address: GET .../services/50008/address-suggest?q={pc}
 *     → {type:"place_qualifier", qualifier_id}
 *     then GET .../services/50008/pages/en-GB/place_calendar.json
 *           ?place_id=qualifier.{id}
 *     → sections[class=QualifiedPlaces].rows[] with {label, place_id}
 *   collection: GET /places/{uuid}/services/50008/events?after&before
 *     → {events:[{day, zone_id, flags:[{name, event_type:"pickup"}]}],
 *        zones:{id: {loc_title:{en-GB:name}}}}
 */

import type { BinAddress, BinCollection } from '../types';
import { jsonApiAdapter } from '../factories/json-api';
import { dedupeCollections } from '../parsing';
import { proxyEndpoint } from '../proxy';

export const CAERPHILLY_GSS_CODE = 'W06000018';

const RECOLLECT_BASE = 'https://api.eu.recollect.net';
const RECOLLECT_AREA = 'CaerphillyCountyUK';
const RECOLLECT_SERVICE_ID = 50008;

const PROXY = proxyEndpoint('council-proxy');

const BROWSER_UA =
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 ' +
  '(KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36';

const RECOLLECT_HEADERS = {
  'User-Agent': BROWSER_UA,
  'Referer': 'https://www.caerphilly.gov.uk/',
  'Origin': 'https://www.caerphilly.gov.uk',
  'Accept': 'application/json',
};

async function recollectFetch(url: string, _init?: RequestInit): Promise<Response | null> {
  if (PROXY) {
    const res = await fetch(PROXY.url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${PROXY.key}`,
      },
      body: JSON.stringify({ url, headers: RECOLLECT_HEADERS }),
    }).catch(() => null);
    if (res?.ok) return res;
  }
  return fetch(url, { headers: RECOLLECT_HEADERS }).catch(() => null);
}

const FLAG_TO_BIN_TYPE: Record<string, BinCollection['bin_type']> = {
  REFUSE: 'general',
  RECYCLING: 'recycling',
  FOOD: 'food',
  GARDEN: 'garden',
  GLASS: 'glass',
  CLINICAL: 'clinical',
};

const FLAG_TO_COLOUR: Record<string, string> = {
  REFUSE: 'black',
  RECYCLING: 'brown',
  FOOD: 'green',
  GARDEN: 'green',
  GLASS: 'green',
  CLINICAL: 'yellow',
};

function inferFrequency(zoneName: string, flagName: string): BinCollection['frequency'] {
  const abbr =
    flagName === 'REFUSE' ? 'ref' :
    flagName === 'RECYCLING' ? 'rec' :
    flagName === 'FOOD' ? 'foo' :
    flagName === 'GARDEN' ? 'foo' : '';

  if (abbr) {
    if (new RegExp(`\\bwkly-?${abbr}\\b`, 'i').test(zoneName)) return 'weekly';
    if (new RegExp(`\\bwk\\d+-?${abbr}\\b`, 'i').test(zoneName)) return 'fortnightly';
  }
  if (/\bwkly\b/i.test(zoneName)) return 'weekly';
  return 'unknown';
}

interface RecollectSuggestion {
  type: string;
  qualifier_id?: string;
  place_id?: string;
}

interface PlaceCalendarPage {
  sections?: Array<{
    class?: string;
    rows?: Array<{ label?: string; place_id?: string }>;
  }>;
}

interface RecollectEvent {
  day: string;
  zone_id?: number;
  flags: Array<{ name: string; subject?: string; event_type?: string }>;
}

interface RecollectEventsResponse {
  events?: RecollectEvent[];
  zones?: Record<string, { name?: string; loc_title?: Record<string, string> }>;
}

export const caerphillyAdapter = jsonApiAdapter({
  gss_code: CAERPHILLY_GSS_CODE,
  fetcher: recollectFetch,

  addressUrl: (postcode) =>
    `${RECOLLECT_BASE}/api/areas/${RECOLLECT_AREA}/services/${RECOLLECT_SERVICE_ID}` +
    `/address-suggest?q=${encodeURIComponent(postcode)}&locale=en-GB`,
  parseAddresses: async (json, postcode): Promise<BinAddress[]> => {
    if (!Array.isArray(json)) return [];
    const qualifier = (json as RecollectSuggestion[])
      .find(r => r.type === 'place_qualifier' && r.qualifier_id);
    if (!qualifier?.qualifier_id) return [];

    const calRes = await recollectFetch(
      `${RECOLLECT_BASE}/api/areas/${RECOLLECT_AREA}/services/${RECOLLECT_SERVICE_ID}` +
      `/pages/en-GB/place_calendar.json?place_id=qualifier.${qualifier.qualifier_id}`,
    );
    // Since late 2026 Recollect answers this page request with HTTP 401 while
    // still returning the full page JSON, so don't gate on res.ok — parse the
    // body and let the QualifiedPlaces check below decide.
    if (!calRes) return [];

    let page: PlaceCalendarPage;
    try { page = (await calRes.json()) as PlaceCalendarPage; } catch { return []; }

    const section = (page.sections ?? []).find(s => s.class === 'QualifiedPlaces');
    const out: BinAddress[] = [];
    for (const row of section?.rows ?? []) {
      if (!row.place_id || !row.label) continue;
      const uuid = row.place_id.split(':')[0];
      if (!uuid) continue;
      out.push({ uprn: uuid, display: row.label, postcode });
    }
    return out;
  },

  collectionUrl: (address) => {
    const after = new Date();
    after.setDate(after.getDate() - 1);
    const before = new Date();
    before.setDate(before.getDate() + 60);
    const fmt = (d: Date) => d.toISOString().slice(0, 10);
    return `${RECOLLECT_BASE}/api/places/${address.uprn}/services/${RECOLLECT_SERVICE_ID}/events` +
      `?after=${fmt(after)}&before=${fmt(before)}&locale=en-GB`;
  },
  parseCollections: (json): BinCollection[] => {
    const data = json as RecollectEventsResponse;
    if (!Array.isArray(data.events)) return [];

    const out: BinCollection[] = [];
    for (const event of data.events) {
      if (!event.day || !Array.isArray(event.flags)) continue;

      const zoneId = String(event.zone_id ?? '');
      const zoneEntry = data.zones?.[zoneId];
      const zoneName = zoneEntry?.loc_title?.['en-GB'] ?? zoneEntry?.name ?? '';

      for (const flag of event.flags) {
        if (flag.event_type !== 'pickup') continue;
        out.push({
          bin_type: FLAG_TO_BIN_TYPE[flag.name] ?? 'other',
          date: event.day,
          colour: FLAG_TO_COLOUR[flag.name] ?? 'unknown',
          frequency: inferFrequency(zoneName, flag.name),
          notes: flag.subject || flag.name,
        });
      }
    }
    out.sort((a, b) => a.date.localeCompare(b.date));
    return dedupeCollections(out);
  },
});
