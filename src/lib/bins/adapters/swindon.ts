/**
 * Swindon Borough Council bin day adapter.
 * GSS: E06000030
 *
 * iShare-based JSONP API for both calls (maps.swindon.gov.uk/getdata.aspx).
 *
 *   Address: service=LocationSearch with the LocalInfoLookup mapsource
 *            → JSONP body { data:[[uprn, ?, displayHtml, …]] }.
 *   Collection: RequestType=LocalInfo with group="Waste Collection Days"
 *               + uid={uprn}
 *               → JSONP body [{ Results: { Bulky_Waste_For_Link: {
 *                  collectionroute: "Friday" }, Clinical_Waste_For_Link: { _:
 *                  "Your next collection day is: Friday" }, … } }].
 *
 * Both calls share the same JSONP wrapper shape — stripped via
 * unwrapResponse.
 */

import type { BinAddress, BinCollection } from '../types';
import { jsonApiAdapter } from '../factories/json-api';
import { dedupeCollections } from '../parsing';

const GSS_CODE = 'E06000030';
const ISHARE_URL = 'https://maps.swindon.gov.uk/getdata.aspx';

const BROWSER_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 ' +
  '(KHTML, like Gecko) Chrome/134.0.0.0 Safari/537.36';

const HEADERS = {
  'User-Agent': BROWSER_UA,
  'Referer': 'https://www.swindon.gov.uk/',
  'Accept': '*/*',
};

const DAY_NAMES: Record<string, number> = {
  sunday: 0, monday: 1, tuesday: 2, wednesday: 3,
  thursday: 4, friday: 5, saturday: 6,
};

function nextDatesForDay(dayName: string, count = 6): string[] {
  const dow = DAY_NAMES[dayName.toLowerCase()];
  if (dow === undefined) return [];

  const dates: string[] = [];
  const d = new Date();
  d.setHours(0, 0, 0, 0);
  const diff = (dow - d.getDay() + 7) % 7;
  d.setDate(d.getDate() + (diff === 0 ? 0 : diff));

  while (dates.length < count) {
    dates.push(d.toISOString().slice(0, 10));
    d.setDate(d.getDate() + 14);
  }
  return dates;
}

interface LocalInfoResult { Results?: Record<string, Record<string, unknown>> }

export const swindonAdapter = jsonApiAdapter({
  gss_code: GSS_CODE,

  addressUrl: (postcode) => {
    const params = new URLSearchParams({
      callback: `_sbc_${Date.now()}`,
      type: 'jsonp',
      service: 'LocationSearch',
      RequestType: 'LocationSearch',
      location: postcode,
      pagesize: '150',
      startnum: '1',
      mapsource: 'mapsources/LocalInfoLookup',
    });
    return `${ISHARE_URL}?${params}`;
  },
  addressRequestInit: () => ({ headers: HEADERS }),
  parseAddresses: (json, postcode): BinAddress[] => {
    const data = json as { data?: unknown[] };
    if (!Array.isArray(data.data) || data.data.length === 0) return [];

    const out: BinAddress[] = [];
    for (const row of data.data) {
      if (!Array.isArray(row)) continue;
      const uprn = String(row[0] ?? '').trim();
      const display = String(row[2] ?? row[7] ?? '').replace(/<[^>]+>/g, '').trim();
      if (uprn && display) out.push({ uprn, display, postcode });
    }
    return out;
  },

  collectionUrl: (address) => {
    const params = new URLSearchParams({
      RequestType: 'LocalInfo',
      ms: 'mapsources/LocalInfoLookup',
      format: 'JSONP',
      callback: 'cb',
      group: 'Waste Collection Days',
      uid: address.uprn,
    });
    return `${ISHARE_URL}?${params}`;
  },
  collectionRequestInit: () => ({ headers: HEADERS }),
  parseCollections: (json): BinCollection[] => {
    const results = json as LocalInfoResult[];
    if (!Array.isArray(results)) return [];

    const collectionsByDay: Record<
      string,
      Array<{ label: string; bin_type: BinCollection['bin_type']; colour: string }>
    > = {};

    for (const item of results) {
      if (!item.Results) continue;
      for (const [key, obj] of Object.entries(item.Results)) {
        if (typeof obj !== 'object' || obj === null) continue;
        const r = obj as Record<string, unknown>;

        if (key === 'Bulky_Waste_For_Link' && typeof r.collectionroute === 'string') {
          const day = r.collectionroute;
          if (!collectionsByDay[day]) collectionsByDay[day] = [];
          collectionsByDay[day].push({ label: 'Rubbish', bin_type: 'general', colour: 'black' });
          collectionsByDay[day].push({ label: 'Recycling', bin_type: 'recycling', colour: 'blue' });
        }

        if (typeof r._ === 'string' && r._.includes('Your next collection day is:')) {
          const dm = (r._ as string).match(/Your next collection day is:\s*(\w+)/i);
          if (dm) {
            const day = dm[1];
            let label = 'General';
            let bin_type: BinCollection['bin_type'] = 'general';
            let colour = 'black';
            if (/Bulky/i.test(key)) { label = 'Rubbish'; bin_type = 'general'; colour = 'black'; }
            else if (/Clinical/i.test(key)) { label = 'Clinical waste'; bin_type = 'clinical'; colour = 'yellow'; }
            if (!collectionsByDay[day]) collectionsByDay[day] = [];
            collectionsByDay[day].push({ label, bin_type, colour });
          }
        }
      }
    }

    const out: BinCollection[] = [];
    for (const [day, binTypes] of Object.entries(collectionsByDay)) {
      for (const date of nextDatesForDay(day, 6)) {
        for (const { label, bin_type, colour } of binTypes) {
          out.push({
            bin_type,
            date,
            colour,
            frequency: 'fortnightly',
            notes: `${label} — collected on ${day}s`,
          });
        }
      }
    }
    return dedupeCollections(out);
  },

  // JSONP wrapper: callback(...) or cb(...) — strip the outer call.
  unwrapResponse: (text) => {
    const m = text.match(/^\s*[a-zA-Z_$][\w$]*\s*\(([\s\S]*)\)\s*;?\s*$/);
    return m ? m[1] : text;
  },
});

export { GSS_CODE as SWINDON_GSS_CODE };
