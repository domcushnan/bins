/**
 * East Hampshire District Council bin day adapter.
 * GSS: E07000085
 *
 * The council's "find your bin calendar" page points residents at its
 * Astun iShare map (maps.easthants.gov.uk). Each property is linked to one
 * of ten mainline calendars, published as a one-page PDF on easthants.gov.uk.
 *
 *   1. GET maps.easthants.gov.uk/getdata.aspx?RequestType=LocationSearch
 *      &mapsource=EHDC/MyHouse&location=<postcode>
 *      → JSON { columns, data } — UniqueId is the UPRN, DisplayName the address.
 *      The search is fuzzy, so we keep only rows whose address holds the postcode.
 *   2. GET getdata.aspx?RequestType=LocalInfo&ms=EHDC/MyHouse&format=JSON
 *      &group=Waste and Recycling|Bin Calendar&uid=<uprn>
 *      → { Results: { Bin_Calendar: { _Calendar: "<pdf url>|<number>" } } }
 *   3. GET the calendar PDF and read it with pdfjs. Dates sit under month
 *      headings ("NOV 2026" then "TUE 3", "TUE 10" ...); each date is drawn on a
 *      coloured tile — green for rubbish (green bin), grey for recycling
 *      (black bin and glass box). We read the tile colour from the drawing
 *      operators that precede each date's text.
 *
 * Food waste (weekly) and garden waste (subscription) are on other calendars
 * and are not included. Past dates (London time) are dropped.
 */

import type { BinAdapter } from './base';
import type { BinAddress, BinCollection } from '../types';
import { assertNotBlocked, dedupeCollections, normalisePostcode, safeFetch } from '../parsing';

export const GSS_CODE = 'E07000085';

const ISHARE_URL = 'https://maps.easthants.gov.uk/getdata.aspx';
const TAG = 'East Hampshire';
const PDF_CACHE_MS = 6 * 60 * 60 * 1000;

const MONTHS: Record<string, number> = {
  JAN: 1, FEB: 2, MAR: 3, APR: 4, MAY: 5, JUN: 6,
  JUL: 7, AUG: 8, SEP: 9, OCT: 10, NOV: 11, DEC: 12,
};

interface IshareTable {
  columns?: string[];
  data?: unknown[][];
}

function compact(s: string): string {
  return s.replace(/\s+/g, '').toUpperCase();
}

/** Turn an iShare LocationSearch table into addresses in the given postcode. */
export function parseEastHampshireAddresses(json: IshareTable, postcode: string): BinAddress[] {
  const cols = json.columns ?? [];
  const rows = json.data ?? [];
  const idIdx = cols.indexOf('UniqueId');
  const nameIdx = cols.indexOf('DisplayName') >= 0 ? cols.indexOf('DisplayName') : cols.indexOf('Name');
  if (idIdx < 0 || nameIdx < 0) {
    if (rows.length === 0) return [];
    throw new Error(`${TAG}: unexpected address search response`);
  }
  const want = compact(postcode);
  const seen = new Set<string>();
  const out: BinAddress[] = [];
  for (const row of rows) {
    const uprn = String(row[idIdx] ?? '').trim();
    const display = String(row[nameIdx] ?? '').replace(/\s+/g, ' ').replace(/\s+,/g, ',').trim();
    if (!/^\d+$/.test(uprn) || !display) continue;
    if (!compact(display).includes(want)) continue;
    if (seen.has(uprn)) continue;
    seen.add(uprn);
    out.push({ uprn, display, postcode });
  }
  return out;
}

/** Pull the calendar PDF URL out of a LocalInfo response. */
export function parseCalendarLink(json: unknown): string | null {
  const raw = (json as { Results?: { Bin_Calendar?: { _Calendar?: unknown } } })?.Results?.Bin_Calendar
    ?._Calendar;
  if (typeof raw !== 'string') return null;
  const url = raw.split('|')[0].trim();
  return /^https:\/\/(www\.)?easthants\.gov\.uk\//i.test(url) ? url : null;
}

/** A piece of the calendar drawing: a filled shape's colour, or a run of text. */
export type CalendarToken = { kind: 'fill'; colour: string } | { kind: 'text'; text: string };

function hexToRgb(hex: string): [number, number, number] | null {
  const m = /^#?([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(hex.trim());
  return m ? [parseInt(m[1], 16), parseInt(m[2], 16), parseInt(m[3], 16)] : null;
}

/** Classify a tile colour: green → rubbish, mid grey → recycling. */
export function tileBin(hex: string): 'general' | 'recycling' | null {
  const rgb = hexToRgb(hex);
  if (!rgb) return null;
  const [r, g, b] = rgb;
  if (g > r + 40 && g > b + 40) return 'general';
  const spread = Math.max(r, g, b) - Math.min(r, g, b);
  const level = (r + g + b) / 3;
  if (spread < 24 && level > 50 && level < 200) return 'recycling';
  return null;
}

/**
 * Walk the calendar's drawing tokens in order and return its collections.
 * A month heading sets the month; each "DAY n" text takes the bin from the
 * last green or grey tile drawn since the previous date.
 */
export function parseCalendarTokens(tokens: CalendarToken[], today: string): BinCollection[] {
  let year = 0;
  let month = 0;
  let bin: 'general' | 'recycling' | null = null;
  const out: BinCollection[] = [];
  for (const t of tokens) {
    if (t.kind === 'fill') {
      const kind = tileBin(t.colour);
      if (kind) bin = kind;
      continue;
    }
    const text = t.text.replace(/\s+/g, ' ').trim().toUpperCase();
    const heading = /^([A-Z]{3}) (\d{4})$/.exec(text);
    if (heading && MONTHS[heading[1]]) {
      month = MONTHS[heading[1]];
      year = Number(heading[2]);
      bin = null;
      continue;
    }
    const day = /^(MON|TUE|WED|THU|FRI|SAT|SUN) (\d{1,2})$/.exec(text);
    if (!day || !month) continue;
    const d = Number(day[2]);
    if (bin && d >= 1 && d <= 31) {
      const date = `${year}-${String(month).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
      if (date >= today) {
        out.push(
          bin === 'general'
            ? { bin_type: 'general', date, colour: 'green', frequency: 'fortnightly', notes: 'Rubbish (green bin)' }
            : {
                bin_type: 'recycling',
                date,
                colour: 'black',
                frequency: 'fortnightly',
                notes: 'Recycling (black bin) and glass box',
              },
        );
      }
    }
    bin = null;
  }
  return dedupeCollections(out).sort((a, b) => a.date.localeCompare(b.date));
}

/** Read the PDF's drawing operators into fill-colour and text tokens. */
async function pdfTokens(data: ArrayBuffer): Promise<CalendarToken[]> {
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const doc = await pdfjs.getDocument({ data: new Uint8Array(data), isEvalSupported: false }).promise;
  const OPS = pdfjs.OPS;
  const tokens: CalendarToken[] = [];
  try {
    for (let p = 1; p <= doc.numPages; p++) {
      const page = await doc.getPage(p);
      const list = await page.getOperatorList();
      let fill = '';
      const stack: string[] = [];
      for (let i = 0; i < list.fnArray.length; i++) {
        const fn = list.fnArray[i];
        const args = list.argsArray[i] as unknown[] | null;
        if (fn === OPS.save) stack.push(fill);
        else if (fn === OPS.restore) fill = stack.pop() ?? '';
        else if (fn === OPS.setFillRGBColor && args && typeof args[0] === 'string') fill = args[0];
        else if (fn === OPS.constructPath && fill) tokens.push({ kind: 'fill', colour: fill });
        else if (fn === OPS.showText && args && Array.isArray(args[0])) {
          const text = (args[0] as unknown[])
            .map(g => (g && typeof g === 'object' && 'unicode' in g ? String((g as { unicode: string }).unicode) : ''))
            .join('');
          if (text.trim()) tokens.push({ kind: 'text', text });
        }
      }
    }
  } finally {
    await doc.destroy();
  }
  return tokens;
}

const pdfCache = new Map<string, { at: number; tokens: CalendarToken[] }>();

async function calendarTokens(url: string): Promise<CalendarToken[]> {
  const hit = pdfCache.get(url);
  if (hit && Date.now() - hit.at < PDF_CACHE_MS) return hit.tokens;
  const res = await safeFetch(url, { tag: TAG, timeoutMs: 30_000, headers: { Accept: 'application/pdf' } });
  if (!res || !res.ok) throw new Error(`${TAG}: calendar PDF failed (HTTP ${res?.status ?? 'no answer'})`);
  const buf = await res.arrayBuffer();
  const head = new TextDecoder().decode(new Uint8Array(buf.slice(0, 5)));
  if (head !== '%PDF-') throw new Error(`${TAG}: calendar link did not return a PDF`);
  const tokens = await pdfTokens(buf);
  pdfCache.set(url, { at: Date.now(), tokens });
  return tokens;
}

function londonToday(now: Date = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Europe/London',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(now);
}

function ishareUrl(params: Record<string, string>): string {
  return `${ISHARE_URL}?${new URLSearchParams(params)}`;
}

export const eastHampshireAdapter: BinAdapter = {
  async lookupAddresses(postcode: string): Promise<BinAddress[]> {
    const pc = normalisePostcode(postcode);
    const res = await safeFetch(
      ishareUrl({
        RequestType: 'LocationSearch',
        location: pc,
        pagesize: '200',
        startnum: '1',
        mapsource: 'EHDC/MyHouse',
      }),
      { tag: TAG, headers: { Accept: 'application/json' } },
    );
    const body = res ? await res.text() : null;
    assertNotBlocked(res, body, TAG);
    if (!res!.ok) throw new Error(`${TAG}: address search failed (HTTP ${res!.status})`);
    let json: IshareTable;
    try {
      json = JSON.parse(body ?? '') as IshareTable;
    } catch {
      throw new Error(`${TAG}: address search returned an unexpected page`);
    }
    return parseEastHampshireAddresses(json, pc);
  },

  async getCollections(address: BinAddress): Promise<BinCollection[]> {
    const res = await safeFetch(
      ishareUrl({
        RequestType: 'LocalInfo',
        ms: 'EHDC/MyHouse',
        format: 'JSON',
        group: 'Waste and Recycling|Bin Calendar',
        uid: address.uprn,
      }),
      { tag: TAG, headers: { Accept: 'application/json' } },
    );
    const body = res ? await res.text() : null;
    assertNotBlocked(res, body, TAG);
    if (!res!.ok) throw new Error(`${TAG}: property lookup failed (HTTP ${res!.status})`);
    let json: unknown;
    try {
      json = JSON.parse(body ?? '');
    } catch {
      throw new Error(`${TAG}: property lookup returned an unexpected page`);
    }
    const url = parseCalendarLink(json);
    if (!url) return [];
    const tokens = await calendarTokens(url);
    const today = londonToday();
    const out = parseCalendarTokens(tokens, today);
    if (out.length === 0 && !tokens.some(t => t.kind === 'text' && /^(MON|TUE|WED|THU|FRI) \d/i.test(t.text.trim()))) {
      throw new Error(`${TAG}: calendar PDF had no recognisable dates`);
    }
    return out;
  },
};
