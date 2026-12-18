/**
 * Fareham Borough Council bin day adapter.
 * GSS: E07000087
 *
 * Fareham's "find your bin day" page is one of the council's own
 * "internet lookups" (fareham.gov.uk/internetlookups). Each lookup also offers
 * its results as a CSV download, which is a plain GET with no session:
 *
 *   1. GET /internetlookups/search_data.aspx?type=CSV
 *          &list=DomesticBinCollections2025on&Road or Postcode={pc}
 *      → one row per property: address, "DD/MM/YYYY (Refuse) and
 *        DD/MM/YYYY (Recycling)", food waste weekday, garden waste
 *        "Weekday DD/MM/YYYY", and a link to the property's calendar
 *        (/bincalendar/intro.aspx?ref={uprn}).
 *   2. GET /bincalendar/intro.aspx?ref={uprn}
 *      → a year of month tables; refuse days carry class="refuse" and
 *        recycling days class="recycle". Days changed for Christmas are
 *        shaded "grey" with no bin marked, so the next dates from step 1
 *        (which already allow for the changes) are merged in.
 *
 * Food waste is published as a weekday only, so it is left out rather than
 * projected across changed holiday dates.
 */

import type { BinAdapter } from './base';
import type { BinAddress, BinCollection } from '../types';
import { assertNotBlocked, normalisePostcode, parseUkDate, redactUrl, safeFetch } from '../parsing';

const GSS_CODE = 'E07000087';
const BASE = 'https://www.fareham.gov.uk';
const LIST = 'DomesticBinCollections2025on';
const TAG = 'Fareham';

const MONTHS = [
  'january', 'february', 'march', 'april', 'may', 'june',
  'july', 'august', 'september', 'october', 'november', 'december',
];

export interface FarehamRow {
  address: string;
  ref: string;
  binInfo: string;
  garden: string;
}

export function csvUrl(postcode: string): string {
  return `${BASE}/internetlookups/search_data.aspx?type=CSV&list=${LIST}` +
    `&${encodeURIComponent('Road or Postcode')}=${encodeURIComponent(postcode)}`;
}

export function calendarUrl(ref: string): string {
  return `${BASE}/bincalendar/intro.aspx?ref=${encodeURIComponent(ref)}`;
}

/** Split CSV text into records, honouring quoted fields and doubled quotes. */
export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === '"') {
        if (text[i + 1] === '"') { field += '"'; i++; } else quoted = false;
      } else field += c;
      continue;
    }
    if (c === '"') quoted = true;
    else if (c === ',') { row.push(field); field = ''; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++;
      row.push(field); field = '';
      if (row.some(f => f.trim() !== '')) rows.push(row);
      row = [];
    } else field += c;
  }
  row.push(field);
  if (row.some(f => f.trim() !== '')) rows.push(row);
  return rows;
}

const compact = (s: string) => s.replace(/\s+/g, '').toUpperCase();

/** Rows of the council's CSV, keeping only properties in `postcode`. */
export function parseRows(text: string, postcode: string): FarehamRow[] {
  const rows = parseCsv(text.replace(/^﻿/, ''));
  const header = rows.shift();
  if (!header || !/^address$/i.test((header[0] ?? '').trim())) {
    throw new Error(`${TAG}: unexpected bin lookup response`);
  }
  const want = compact(postcode);
  const out: FarehamRow[] = [];
  for (const r of rows) {
    const address = (r[0] ?? '').replace(/\s+/g, ' ').trim();
    const ref = /ref=(\d+)/.exec(r[4] ?? '')?.[1];
    if (!address || !ref) continue;
    if (want && !compact(address).endsWith(want)) continue;
    out.push({ address, ref, binInfo: r[1] ?? '', garden: r[3] ?? '' });
  }
  return out;
}

function titleCase(s: string): string {
  return s.toLowerCase().replace(/\b([a-z])/g, (m) => m.toUpperCase());
}

export function rowsToAddresses(rows: FarehamRow[], postcode: string): BinAddress[] {
  const seen = new Set<string>();
  const out: BinAddress[] = [];
  for (const r of rows) {
    if (seen.has(r.ref)) continue;
    seen.add(r.ref);
    const display = titleCase(r.address).replace(/,\s*[A-Z0-9]{2,4}\s*\d[A-Z]{2}$/i, '').trim();
    out.push({ uprn: r.ref, display, postcode });
  }
  return out;
}

/** Today's date in London as YYYY-MM-DD. */
export function londonToday(now: Date = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Europe/London', year: 'numeric', month: '2-digit', day: '2-digit',
  }).format(now);
}

const REFUSE = { bin_type: 'general' as const, colour: 'green', frequency: 'fortnightly' as const, notes: 'Refuse (green-top bin)' };
const RECYCLING = { bin_type: 'recycling' as const, colour: 'blue', frequency: 'fortnightly' as const, notes: 'Recycling (blue-top bin)' };
const GARDEN = { bin_type: 'garden' as const, colour: 'unknown', frequency: 'fortnightly' as const, notes: 'Garden waste (subscribers only)' };

/** Next dates the CSV row gives for refuse, recycling and garden waste. */
export function rowToCollections(row: FarehamRow, now: Date = new Date()): BinCollection[] {
  const out: BinCollection[] = [];
  for (const m of row.binInfo.matchAll(/(\d{1,2}\/\d{1,2}\/\d{4})\s*\(([^)]+)\)/g)) {
    const date = parseUkDate(m[1], now);
    if (!date) continue;
    if (/refuse/i.test(m[2])) out.push({ ...REFUSE, date });
    else if (/recycl/i.test(m[2])) out.push({ ...RECYCLING, date });
  }
  const g = /(\d{1,2}\/\d{1,2}\/\d{4})/.exec(row.garden);
  const gDate = g ? parseUkDate(g[1], now) : null;
  if (gDate) out.push({ ...GARDEN, date: gDate });
  return out;
}

/** Refuse and recycling days marked in the property's calendar page. */
export function calendarToCollections(html: string): BinCollection[] {
  const out: BinCollection[] = [];
  const tables = html.split(/<caption>/i).slice(1);
  for (const t of tables) {
    const cap = /^\s*([A-Za-z]+)\s+(\d{4})\s*<\/caption>/.exec(t);
    if (!cap) continue;
    const month = MONTHS.indexOf(cap[1].toLowerCase()) + 1;
    if (month < 1) continue;
    const body = t.split(/<\/table>/i)[0];
    for (const m of body.matchAll(/<td[^>]*class="(refuse|recycle)"[^>]*>\s*(\d{1,2})\s*<\/td>/gi)) {
      const date = `${cap[2]}-${String(month).padStart(2, '0')}-${m[2].padStart(2, '0')}`;
      out.push(m[1].toLowerCase() === 'refuse' ? { ...REFUSE, date } : { ...RECYCLING, date });
    }
  }
  return out;
}

export function mergeCollections(lists: BinCollection[][], now: Date = new Date()): BinCollection[] {
  const today = londonToday(now);
  const seen = new Set<string>();
  const out: BinCollection[] = [];
  for (const c of lists.flat()) {
    if (c.date < today) continue;
    const key = `${c.date}:${c.bin_type}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(c);
  }
  return out.sort((a, b) => a.date.localeCompare(b.date) || a.bin_type.localeCompare(b.bin_type));
}

async function fetchRows(postcode: string): Promise<FarehamRow[]> {
  const url = csvUrl(postcode);
  const res = await safeFetch(url, { tag: TAG, headers: { Accept: 'text/csv,*/*' } });
  const body = res ? await res.text() : null;
  assertNotBlocked(res, body, TAG);
  if (!res!.ok) throw new Error(`${TAG}: HTTP ${res!.status} from ${redactUrl(url)}`);
  return parseRows(body ?? '', postcode);
}

export const farehamAdapter: BinAdapter = {
  async lookupAddresses(rawPostcode: string): Promise<BinAddress[]> {
    const postcode = normalisePostcode(rawPostcode);
    return rowsToAddresses(await fetchRows(postcode), postcode);
  },

  async getCollections(address: BinAddress): Promise<BinCollection[]> {
    const postcode = normalisePostcode(address.postcode);
    const row = (await fetchRows(postcode)).find(r => r.ref === String(address.uprn));
    if (!row) throw new Error(`${TAG}: property not found in bin lookup`);

    const url = calendarUrl(row.ref);
    const res = await safeFetch(url, { tag: TAG });
    const html = res ? await res.text() : null;
    assertNotBlocked(res, html, TAG);
    if (!res!.ok) throw new Error(`${TAG}: HTTP ${res!.status} from ${redactUrl(url)}`);
    if (!/<caption>/i.test(html ?? '')) throw new Error(`${TAG}: unexpected calendar page`);

    return mergeCollections([rowToCollections(row), calendarToCollections(html ?? '')]);
  },
};

export { GSS_CODE as FAREHAM_GSS_CODE };
