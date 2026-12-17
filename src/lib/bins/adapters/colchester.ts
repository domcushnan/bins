/**
 * Colchester City Council bin day adapter.
 * GSS: E07000071
 *
 * The council's "your recycling calendar" page (colchester.gov.uk, a Power
 * Pages portal) runs a small Vue app that makes two anonymous JSON calls:
 *
 *   1. GET https://www.colchester.gov.uk/_api/new_llpgs
 *          ?$select=new_llpgid,new_saon,new_paon,new_street,new_postcoide,new_name
 *          &$filter=(new_postcoide eq '{postcode}')
 *        → { value: [{ new_llpgid (GUID), new_name, new_saon, new_paon, … }] }
 *   2. GET https://new-llpg-app.azurewebsites.net/api/calendar/{llpgid}
 *        → { Weeks: [{ Rows: { Tuesday: [{ Name }], … } }, …],
 *            DatesOfFirstCollectionDays: { Tuesday: "2026-12-15T00:00:00", … } }
 *
 * The calendar is a repeating pattern, not a list of dates: week n uses
 * Weeks[n % Weeks.length], and each weekday's date is that weekday's first
 * collection date plus n weeks (2n weeks when the pattern has a single week,
 * which means a fortnightly cycle). We project the pattern the same way the
 * council's page does. The id we store is the LLPG record's GUID; the
 * council's address records don't expose a UPRN.
 */

import type { BinAdapter } from './base';
import type { BinAddress, BinCollection } from '../types';
import { londonDateKey } from '../collection-time';
import { dedupeCollections, inferBinTypeWith, normalisePostcode, redactUrl, safeFetch } from '../parsing';

const GSS_CODE = 'E07000071';
const ADDRESS_URL = 'https://www.colchester.gov.uk/_api/new_llpgs';
const CALENDAR_URL = 'https://new-llpg-app.azurewebsites.net/api/calendar/';
const TAG = 'colchester';

/** How many weeks of the pattern to project. */
const HORIZON_WEEKS = 8;
const WEEK_MS = 7 * 24 * 60 * 60 * 1000;

const POSTCODE_RE = /^[A-Z]{1,2}\d[A-Z\d]? \d[A-Z]{2}$/;
const GUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export interface ColchesterLlpg {
  new_llpgid?: string;
  new_name?: string | null;
  new_saon?: string | null;
  new_paon?: string | null;
  new_street?: string | null;
  new_postcoide?: string | null;
}

export interface ColchesterWeek {
  Rows?: Record<string, Array<{ Name?: string }> | null>;
  WeekOne?: boolean;
}

export interface ColchesterCalendar {
  Weeks?: ColchesterWeek[] | null;
  DatesOfFirstCollectionDays?: Record<string, string | null> | null;
}

const EXTRA_TYPES: ReadonlyArray<readonly [RegExp, BinCollection['bin_type']]> = [
  [/non-?recyclable/i, 'general'],
  [/glass/i, 'glass'],
  [/garden/i, 'garden'],
];

const COLOUR_WORDS = ['black', 'blue', 'green', 'brown', 'grey', 'purple', 'red', 'white', 'clear', 'orange', 'yellow'];

function colourFor(name: string): string {
  const lower = name.toLowerCase();
  return COLOUR_WORDS.find(c => new RegExp(`\\b${c}\\b`).test(lower)) ?? 'unknown';
}

/** `logUrl` is what errors name: the endpoint without the address id. */
async function getJson<T>(url: string, logUrl: string): Promise<T> {
  const res = await safeFetch(url, { headers: { Accept: 'application/json' }, tag: TAG });
  const where = redactUrl(logUrl);
  if (!res) throw new Error(`Colchester service unreachable (${where})`);
  if (!res.ok) throw new Error(`Colchester service HTTP ${res.status} (${where})`);
  try {
    return (await res.json()) as T;
  } catch {
    throw new Error(`Colchester service returned non-JSON (${where})`);
  }
}

export function llpgsToAddresses(rows: ColchesterLlpg[], postcode: string): BinAddress[] {
  const numberOf = (r: ColchesterLlpg) => parseInt(String(r.new_paon ?? '').replace(/\D+/g, ''), 10) || 0;
  return rows
    .filter(r => typeof r.new_llpgid === 'string' && GUID_RE.test(r.new_llpgid))
    .slice()
    .sort((a, b) => numberOf(a) - numberOf(b))
    .map(r => {
      const name = (r.new_name || [r.new_paon, r.new_street].filter(Boolean).join(' ')).trim();
      const saon = (r.new_saon ?? '').trim();
      const display = saon && !name.toUpperCase().includes(saon.toUpperCase()) ? `${saon}, ${name}` : name;
      return {
        uprn: r.new_llpgid!.toLowerCase(),
        display: display.replace(/\s+/g, ' '),
        postcode: (r.new_postcoide ?? '').trim().toUpperCase() || postcode,
      };
    })
    .filter(a => a.display);
}

export function calendarToCollections(cal: ColchesterCalendar, now: Date = new Date()): BinCollection[] {
  const weeks = Array.isArray(cal.Weeks) ? cal.Weeks : [];
  const firsts = cal.DatesOfFirstCollectionDays ?? {};
  if (weeks.length === 0) return [];
  const today = londonDateKey(now);
  const stride = weeks.length === 1 ? 2 : 1;

  // How often each stream turns up across one cycle, for the frequency label.
  const appearances = new Map<string, number>();
  for (const w of weeks) {
    const names = new Set<string>();
    for (const items of Object.values(w.Rows ?? {})) for (const it of items ?? []) if (it?.Name) names.add(it.Name.trim());
    for (const n of names) appearances.set(n, (appearances.get(n) ?? 0) + 1);
  }
  const frequencyOf = (name: string): BinCollection['frequency'] => {
    const seen = appearances.get(name) ?? 0;
    if (stride === 1 && seen === weeks.length) return 'weekly';
    if ((stride === 2 && seen === 1) || (stride === 1 && weeks.length === 2 && seen === 1)) return 'fortnightly';
    return 'unknown';
  };

  const out: BinCollection[] = [];
  // First dates can sit up to a cycle in the past, so run a cycle past the
  // horizon and trim afterwards.
  for (let n = 0; n < HORIZON_WEEKS + weeks.length; n++) {
    const week = weeks[n % weeks.length];
    for (const [day, items] of Object.entries(week.Rows ?? {})) {
      const first = firsts[day];
      if (!first || !/^\d{4}-\d{2}-\d{2}/.test(first)) continue;
      const [y, m, d] = first.slice(0, 10).split('-').map(Number);
      const date = new Date(Date.UTC(y, m - 1, d) + n * stride * WEEK_MS).toISOString().slice(0, 10);
      if (date < today) continue;
      for (const it of items ?? []) {
        const name = (it?.Name ?? '').trim();
        if (!name) continue;
        out.push({
          bin_type: inferBinTypeWith(EXTRA_TYPES, name),
          date,
          colour: colourFor(name),
          frequency: frequencyOf(name),
          notes: name,
        });
      }
    }
  }
  const horizon = new Date(Date.parse(`${today}T00:00:00Z`) + HORIZON_WEEKS * WEEK_MS).toISOString().slice(0, 10);
  return dedupeCollections(out.filter(c => c.date <= horizon)).sort(
    (a, b) => a.date.localeCompare(b.date) || a.bin_type.localeCompare(b.bin_type),
  );
}

export const colchesterAdapter: BinAdapter = {
  async lookupAddresses(rawPostcode: string): Promise<BinAddress[]> {
    const postcode = normalisePostcode(rawPostcode);
    if (!POSTCODE_RE.test(postcode)) return [];
    const query =
      '$select=new_llpgid,new_saon,new_paon,new_street,new_postcoide,new_name' +
      `&$filter=${encodeURIComponent(`(new_postcoide eq '${postcode}')`)}`;
    const data = await getJson<{ value?: ColchesterLlpg[] }>(`${ADDRESS_URL}?${query}`, ADDRESS_URL);
    if (!data || !Array.isArray(data.value)) throw new Error('Colchester address lookup: unexpected response');
    return llpgsToAddresses(data.value, postcode);
  },

  async getCollections(address: BinAddress): Promise<BinCollection[]> {
    const id = String(address.uprn).trim();
    if (!GUID_RE.test(id)) throw new Error('Colchester: invalid address id');
    const cal = await getJson<ColchesterCalendar>(`${CALENDAR_URL}${encodeURIComponent(id)}`, CALENDAR_URL);
    if (!cal || typeof cal !== 'object' || !('Weeks' in cal)) {
      throw new Error('Colchester calendar: unexpected response');
    }
    return calendarToCollections(cal);
  },
};

export { GSS_CODE as COLCHESTER_GSS_CODE };
