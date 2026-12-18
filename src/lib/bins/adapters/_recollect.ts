/**
 * Shared helper for UK councils that use the Recollect EU widget
 * (api.eu.recollect.net). Each council is identified by:
 *   - area:       e.g. "StirlingUK", "EastAyrshireUK"
 *   - serviceId:  numeric service id (e.g. 50013 for Stirling)
 *
 * Flow:
 *   1. address-suggest → JSON [{type:"place_qualifier", qualifier_id, ...}]
 *   2. /pages/en-GB/place_calendar.json?place_id=qualifier.{id}
 *      → sections[class=QualifiedPlaces].rows[] with {label, place_id}
 *      Only successful public responses may supply choices.
 *   3. /places/{uuid}/services/{serviceId}/events?after&before
 *      → {events: [{day, flags:[{name, subject, event_type:"pickup"}]}]}
 *
 * For councils whose address-suggest returns the addresses directly (no
 * qualifier indirection — like Middlesbrough), this helper doesn't apply;
 * use jsonApiAdapter directly.
 */

import type { BinAdapter } from './base';
import type { BinAddress, BinCollection } from '../types';
import { jsonApiAdapter } from '../factories/json-api';
import { assertNotBlocked, dedupeCollections } from '../parsing';

export interface RecollectFlagMap {
  [flagName: string]: { bin_type: BinCollection['bin_type']; colour: string };
}

export interface RecollectAdapterConfig {
  gss_code: string;
  area: string;
  serviceId: number;
  referer: string;
  flagMap: RecollectFlagMap;
  /** Default frequency to record on each collection. Defaults to 'fortnightly'. */
  defaultFrequency?: BinCollection['frequency'];
  /** Days ahead to fetch events. Defaults to 90. */
  daysAhead?: number;
}

const RECOLLECT_BASE = 'https://api.eu.recollect.net';

interface RecollectQualifier { type: string; qualifier_id?: string }
interface PlaceRow { label?: string; place_id?: string }
interface PlaceCalendarPage {
  sections?: Array<{ class?: string; rows?: PlaceRow[] }>;
}
interface RecollectFlag { name: string; subject?: string; event_type?: string }
interface RecollectEvent { day: string; flags: RecollectFlag[] }
interface RecollectEventsResponse { events?: RecollectEvent[] }

export function recollectAdapter(config: RecollectAdapterConfig): BinAdapter {
  const headers = {
    'User-Agent':
      'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 ' +
      '(KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
    'Accept': 'application/json',
    'Referer': config.referer,
  };
  const frequency = config.defaultFrequency ?? 'fortnightly';
  const daysAhead = config.daysAhead ?? 90;

  return jsonApiAdapter({
    gss_code: config.gss_code,

    addressUrl: (postcode) =>
      `${RECOLLECT_BASE}/api/areas/${config.area}/services/waste/address-suggest` +
      `?q=${encodeURIComponent(postcode)}&locale=en-GB`,
    addressRequestInit: () => ({ headers }),
    parseAddresses: async (json, postcode): Promise<BinAddress[]> => {
      if (!Array.isArray(json)) return [];
      const q = (json as RecollectQualifier[])
        .find(r => r.type === 'place_qualifier' && r.qualifier_id);
      if (!q?.qualifier_id) return [];

      const res = await fetch(
        `${RECOLLECT_BASE}/api/areas/${config.area}/services/${config.serviceId}` +
          `/pages/en-GB/place_calendar.json?place_id=qualifier.${q.qualifier_id}`,
        { headers, signal: AbortSignal.timeout(15000) },
      ).catch(() => null);
      assertNotBlocked(res, null, 'Recollect address selection');
      if (!res?.ok) return [];

      let page: PlaceCalendarPage;
      try { page = (await res.json()) as PlaceCalendarPage; } catch { return []; }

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
      const before = new Date();
      before.setDate(after.getDate() + daysAhead);
      const fmt = (d: Date) => d.toISOString().slice(0, 10);
      return `${RECOLLECT_BASE}/api/places/${address.uprn}/services/${config.serviceId}/events` +
        `?after=${fmt(after)}&before=${fmt(before)}&locale=en-GB`;
    },
    collectionRequestInit: () => ({ headers }),
    parseCollections: (json): BinCollection[] => {
      const data = json as RecollectEventsResponse;
      if (!Array.isArray(data.events)) return [];

      const out: BinCollection[] = [];
      for (const event of data.events) {
        if (!event.day || !Array.isArray(event.flags)) continue;
        for (const flag of event.flags) {
          if (flag.event_type !== 'pickup') continue;
          const mapped = config.flagMap[flag.name];
          if (!mapped) continue;
          out.push({
            bin_type: mapped.bin_type,
            date: event.day,
            colour: mapped.colour,
            frequency,
            notes: flag.subject ?? flag.name,
          });
        }
      }
      out.sort((a, b) => a.date.localeCompare(b.date));
      return dedupeCollections(out);
    },
  });
}
