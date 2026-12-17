/**
 * Glasgow City Council bin day adapter.
 * GSS: S12000049
 *
 * Glasgow's "Refuse and Recycling Calendar" is an ASP.NET WebForms app on
 * onlineservices.glasgow.gov.uk. It needs no browser: all of its state lives
 * in the hidden __VIEWSTATE / __EVENTVALIDATION fields of each page (no
 * session cookie), so any postback can be replayed from the page it came from.
 *
 * Address lookup (AddressSearch.aspx):
 *   1. GET  → blank search form
 *   2. POST the postcode as the search box + image-button click → a DataGrid
 *      of addresses. Each row is either
 *        - "Select{i}": a __doPostBack link that answers 302 →
 *          CollectionsCalendar.aspx?UPRN=<uprn>, which is how we learn the UPRN
 *        - "Expand{i}": an image button for a building with several flats;
 *          posting it returns a grid of those flats, each with its own Select
 *      Long grids page with "Page{n}" __doPostBack links.
 *
 * Schedule (PrintCalendar.aspx?UPRN=<uprn>&Year=<yyyy>): a printable year of
 * twelve month tables. Each day cell holds a bin icon per collection
 * (cal_Green.png, cal_Blue.png, ...). We read this year and next year so the
 * schedule does not run out in December.
 */

import type { BinAdapter } from './base';
import type { BinAddress, BinCollection } from '../types';
import { normalisePostcode, safeFetch } from '../parsing';

export const GSS_CODE = 'S12000049';

const BASE_URL = 'https://onlineservices.glasgow.gov.uk/forms/refuseandrecyclingcalendar/';
const SEARCH_URL = `${BASE_URL}AddressSearch.aspx`;
const TAG = 'glasgow';
const CONCURRENCY = 4;
/** Postbacks per lookup, as a guard against a grid that never stops paging. */
const MAX_POSTBACKS = 120;
const LOOKAHEAD_DAYS = 120;

const SEARCH_BOX = 'ctl00$Application$Addresses$Search';
const SEARCH_BUTTON = 'ctl00$Application$Addresses$ImageButton';

// ── Address grid ─────────────────────────────────────────────────────────────

export interface GridRow {
  kind: 'select' | 'expand';
  /** Postback target, e.g. ctl00$Application$Addresses$Select0. */
  target: string;
  text: string;
}

export interface AddressGrid {
  rows: GridRow[];
  /** Pager postback targets other than the current page, keyed by page number. */
  pages: Map<number, string>;
}

function decodeEntities(s: string): string {
  return s
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCharCode(parseInt(n, 16)))
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&nbsp;/g, ' ')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&');
}

function cellText(html: string): string {
  return decodeEntities(html.replace(/<[^>]*>/g, ' ')).replace(/\s+/g, ' ').trim();
}

export function parseAddressGrid(html: string): AddressGrid {
  const rows: GridRow[] = [];
  const pages = new Map<number, string>();
  const start = html.indexOf('class="DataGrid"');
  if (start < 0) return { rows, pages };
  const end = html.indexOf('</table>', start);
  const grid = html.slice(start, end < 0 ? undefined : end);

  for (const m of grid.matchAll(/<tr[^>]*class="(DataGrid(?:Alternating)?ItemStyle|DataGridPagerStyle)"[^>]*>([\s\S]*?)<\/tr>/g)) {
    const [, cls, body] = m;
    if (cls === 'DataGridPagerStyle') {
      for (const p of body.matchAll(/__doPostBack\((?:&#39;|')([^'&]*\$Page(\d+))(?:&#39;|')/g)) {
        pages.set(Number(p[2]), p[1]);
      }
      continue;
    }
    const cells = [...body.matchAll(/<td[^>]*>([\s\S]*?)<\/td>/g)].map(c => c[1]);
    const text = cellText(cells[cells.length - 1] ?? '');
    if (!text) continue;
    const select = /__doPostBack\((?:&#39;|')([^'&]*\$Select\d+)(?:&#39;|')/.exec(body);
    const expand = /<input[^>]*type="image"[^>]*name="([^"]*\$Expand\d+)"/.exec(body)
      ?? /<input[^>]*name="([^"]*\$Expand\d+)"[^>]*type="image"/.exec(body);
    if (select) rows.push({ kind: 'select', target: select[1], text });
    else if (expand) rows.push({ kind: 'expand', target: expand[1], text });
  }
  return { rows, pages };
}

function hiddenField(html: string, name: string): string {
  const re = new RegExp(`<input[^>]*name="${name}"[^>]*value="([^"]*)"`);
  const m = re.exec(html) ?? new RegExp(`<input[^>]*value="([^"]*)"[^>]*name="${name}"`).exec(html);
  return m ? decodeEntities(m[1]) : '';
}

/** The form fields a postback from `html` must carry, plus the given extras. */
export function postbackBody(html: string, extra: Record<string, string>): string {
  return new URLSearchParams({
    __EVENTTARGET: '',
    __EVENTARGUMENT: '',
    __VIEWSTATE: hiddenField(html, '__VIEWSTATE'),
    __VIEWSTATEGENERATOR: hiddenField(html, '__VIEWSTATEGENERATOR'),
    __EVENTVALIDATION: hiddenField(html, '__EVENTVALIDATION'),
    ...extra,
  }).toString();
}

/** UPRN from a select postback's redirect (Location header or "Object moved" body). */
export function uprnFromRedirect(location: string | null, body: string): string | null {
  const m = /[?&]UPRN=(\d+)/i.exec(location ?? '') ?? /[?&]UPRN=(\d+)/i.exec(body);
  return m ? m[1] : null;
}

async function post(html: string, extra: Record<string, string>, manual = false): Promise<Response | null> {
  return safeFetch(SEARCH_URL, {
    method: 'POST',
    redirect: manual ? 'manual' : 'follow',
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded',
      Origin: 'https://onlineservices.glasgow.gov.uk',
      Referer: SEARCH_URL,
    },
    body: postbackBody(html, extra),
    tag: TAG,
  });
}

async function postForHtml(html: string, extra: Record<string, string>): Promise<string | null> {
  const res = await post(html, extra);
  if (!res?.ok) return null;
  return res.text();
}

const imageClick = (name: string) => ({ [`${name}.x`]: '8', [`${name}.y`]: '8' });

/** Run `fn` over `items`, at most `limit` at a time, keeping order. */
async function mapLimit<T, R>(items: T[], limit: number, fn: (t: T) => Promise<R>): Promise<R[]> {
  const out = new Array<R>(items.length);
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.min(limit, items.length) }, async () => {
      while (next < items.length) {
        const i = next++;
        out[i] = await fn(items[i]);
      }
    }),
  );
  return out;
}

interface Pending { page: string; row: GridRow }

/**
 * Walk the grid: follow paging and flat expansions, collecting every
 * selectable row together with the page whose view state can select it.
 */
async function collectSelectable(firstPage: string): Promise<Pending[]> {
  const found: Pending[] = [];
  let budget = MAX_POSTBACKS;

  async function walk(page: string, depth: number): Promise<void> {
    const pagesSeen = new Set<number>([1]);
    const queue = [page];
    while (queue.length) {
      const current = queue.shift()!;
      const grid = parseAddressGrid(current);
      for (const row of grid.rows) {
        if (row.kind === 'select') {
          found.push({ page: current, row });
        } else if (depth === 0 && budget-- > 0) {
          const flats = await postForHtml(current, imageClick(row.target));
          if (flats) await walk(flats, depth + 1);
        }
      }
      for (const [n, target] of grid.pages) {
        if (pagesSeen.has(n) || budget-- <= 0) continue;
        pagesSeen.add(n);
        const next = await postForHtml(current, { __EVENTTARGET: target });
        if (next) queue.push(next);
      }
    }
  }

  await walk(firstPage, 0);
  return found;
}

async function selectUprn(p: Pending): Promise<string | null> {
  const res = await post(p.page, { __EVENTTARGET: p.row.target }, true);
  if (!res) return null;
  const body = res.status >= 300 && res.status < 400 ? '' : await res.text().catch(() => '');
  return uprnFromRedirect(res.headers.get('location'), body);
}

function compactPostcode(s: string): string {
  return s.replace(/\s+/g, '').toUpperCase();
}

/** Drop the trailing ", G12 3AB" the grid repeats on every row. */
export function tidyAddress(text: string, postcode: string): string {
  const pc = compactPostcode(postcode);
  const parts = text.split(',').map(s => s.trim()).filter(Boolean);
  if (parts.length > 1 && compactPostcode(parts[parts.length - 1]) === pc) parts.pop();
  return parts.join(', ');
}

// ── Calendar ─────────────────────────────────────────────────────────────────

const MONTHS = [
  'january', 'february', 'march', 'april', 'may', 'june',
  'july', 'august', 'september', 'october', 'november', 'december',
];

/** Icon file → our bin type, colour and Glasgow's own name for the stream. */
const ICONS: Record<string, { bin_type: BinCollection['bin_type']; colour: string; notes: string }> = {
  green: { bin_type: 'general', colour: 'green', notes: 'General waste' },
  blue: { bin_type: 'recycling', colour: 'blue', notes: 'Paper, card and cardboard' },
  grey: { bin_type: 'recycling', colour: 'grey', notes: 'Plastics, cans and cartons' },
  brown: { bin_type: 'garden', colour: 'brown', notes: 'Organic (garden and food) waste' },
  food: { bin_type: 'food', colour: 'grey', notes: 'Food waste' },
  purple: { bin_type: 'glass', colour: 'purple', notes: 'Glass' },
  ash: { bin_type: 'other', colour: 'grey', notes: 'Ash bin' },
};

function iconKey(src: string): string | null {
  const m = /(?:cal_|\/)([a-z]+?)(?:Bin)?\.(?:png|gif)$/i.exec(src);
  if (!m) return null;
  const key = m[1].toLowerCase();
  return key === 'spacer' ? null : key;
}

/**
 * Parse PrintCalendar.aspx for one year. Only the month tables are read; the
 * legend at the foot of the page (also cal_*.png icons) sits outside them.
 */
export function parsePrintCalendar(html: string, year: number): Array<{ date: string; key: string }> {
  const out: Array<{ date: string; key: string }> = [];
  const parts = html.split(/<table[^>]*title="Calendar"[^>]*>/).slice(1);
  for (const part of parts) {
    const monthName = /\b(January|February|March|April|May|June|July|August|September|October|November|December)\b/i
      .exec(part.replace(/<[^>]*>/g, ' ').slice(0, 2000));
    if (!monthName) continue;
    const month = MONTHS.indexOf(monthName[1].toLowerCase()) + 1;
    // Each day is a nested table whose first cell is the right-aligned day number.
    const days = part.split(/<td[^>]*align="right"[^>]*colspan="2"[^>]*>\s*/).slice(1);
    for (const day of days) {
      const num = /^(\d{1,2})\s*</.exec(day);
      if (!num) continue;
      const d = Number(num[1]);
      // The day's own nested table ends at the first </table>; past it lie the
      // following cells or, after the 31st, the legend.
      const close = day.indexOf('</table>');
      const cell = close < 0 ? day : day.slice(0, close);
      for (const img of cell.matchAll(/<img[^>]*src="([^"]+)"/g)) {
        const key = iconKey(img[1]);
        if (!key) continue;
        const date = `${year}-${String(month).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
        out.push({ date, key });
      }
    }
  }
  return out;
}

function londonToday(now: Date): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/London' }).format(now);
}

export function calendarToCollections(
  entries: Array<{ date: string; key: string }>,
  now: Date = new Date(),
): BinCollection[] {
  const today = londonToday(now);
  const until = new Date(`${today}T00:00:00Z`);
  until.setUTCDate(until.getUTCDate() + LOOKAHEAD_DAYS);
  const last = until.toISOString().slice(0, 10);

  // Gap between a stream's own dates gives its frequency.
  const byKey = new Map<string, string[]>();
  for (const e of entries) byKey.set(e.key, [...(byKey.get(e.key) ?? []), e.date]);
  const freq = new Map<string, { frequency: BinCollection['frequency']; days?: number }>();
  for (const [key, dates] of byKey) {
    const sorted = [...new Set(dates)].sort();
    const gaps = sorted.slice(1).map((d, i) => Math.round((Date.parse(d) - Date.parse(sorted[i])) / 86_400_000));
    const days = gaps.sort((a, b) => a - b)[Math.floor(gaps.length / 2)];
    const frequency = days === 7 ? 'weekly' : days === 14 ? 'fortnightly' : days >= 28 && days <= 31 ? 'monthly' : 'unknown';
    freq.set(key, { frequency, days });
  }

  const out: BinCollection[] = [];
  for (const e of entries) {
    if (e.date < today || e.date > last) continue;
    const info = ICONS[e.key] ?? { bin_type: 'other' as const, colour: e.key, notes: `${e.key} bin` };
    const f = freq.get(e.key);
    // Glasgow runs some streams every 21 or 56 days; say so rather than "unknown".
    const notes = f?.frequency === 'unknown' && f.days ? `${info.notes}, every ${f.days} days` : info.notes;
    out.push({ ...info, notes, date: e.date, frequency: f?.frequency ?? 'unknown' });
  }
  out.sort((a, b) => a.date.localeCompare(b.date));
  // Blue and grey are both "recycling": keep them apart by colour, not type.
  const seen = new Set<string>();
  return out.filter(c => {
    const k = `${c.date}:${c.bin_type}:${c.colour}`;
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
}

async function fetchYear(uprn: string, year: number): Promise<Array<{ date: string; key: string }> | null> {
  const url = `${BASE_URL}PrintCalendar.aspx?UPRN=${encodeURIComponent(uprn)}&Year=${year}`;
  const res = await safeFetch(url, { tag: TAG, headers: { Referer: `${BASE_URL}CollectionsCalendar.aspx?UPRN=${uprn}` } });
  if (!res?.ok) {
    if (res) console.warn(`[${TAG}] HTTP ${res.status} for calendar`);
    return null;
  }
  return parsePrintCalendar(await res.text(), year);
}

// ── Adapter ──────────────────────────────────────────────────────────────────

export const glasgowAdapter: BinAdapter = {
  async lookupAddresses(postcode: string): Promise<BinAddress[]> {
    const pc = normalisePostcode(postcode);
    const formRes = await safeFetch(SEARCH_URL, { tag: TAG });
    if (!formRes?.ok) return [];
    const form = await formRes.text();
    const first = await postForHtml(form, { [SEARCH_BOX]: pc, ...imageClick(SEARCH_BUTTON) });
    if (!first) return [];

    const pending = await collectSelectable(first);
    const uprns = await mapLimit(pending, CONCURRENCY, selectUprn);

    const seen = new Set<string>();
    const out: BinAddress[] = [];
    pending.forEach((p, i) => {
      const uprn = uprns[i];
      if (!uprn || seen.has(uprn)) return;
      seen.add(uprn);
      out.push({ uprn, display: tidyAddress(p.row.text, pc), postcode: pc });
    });
    return out;
  },

  async getCollections(address: BinAddress): Promise<BinCollection[]> {
    const uprn = String(address.uprn).replace(/\D/g, '');
    if (!uprn) return [];
    const year = Number(londonToday(new Date()).slice(0, 4));
    const [thisYear, nextYear] = await Promise.all([fetchYear(uprn, year), fetchYear(uprn, year + 1)]);
    if (!thisYear && !nextYear) return [];
    return calendarToCollections([...(thisYear ?? []), ...(nextYear ?? [])]);
  },
};
