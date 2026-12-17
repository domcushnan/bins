/**
 * North East Lincolnshire Council bin day adapter.
 * GSS: E06000012
 *
 * nelincs.gov.uk is WordPress. Its site search box doubles as the bin
 * lookup: typing a postcode calls the search plugin's admin-ajax action, which
 * returns matching addresses, and each links to the refuse collection
 * schedule page for that UPRN.
 *
 *   1. GET  /refuse-collection-schedule/          → `nelincsSearch.nonce` in the page
 *   2. GET  /wp-admin/admin-ajax.php?action=nelincs_search&nonce=…&q={postcode}
 *        → { addresses: [{ address, uprn }], pages, … }
 *   3. GET  /refuse-collection-schedule/?uprn={uprn}
 *        → HTML with a FullCalendar set up inline:
 *          eventSources: [{ events: [{ title: '…', start: 'YYYY-MM-DD' }, …], color: '#…' }, …]
 */

import type { BinAdapter } from './base';
import type { BinAddress, BinCollection } from '../types';
import { inferBinType, normalisePostcode, safeFetch } from '../parsing';

const GSS_CODE = 'E06000012';
const BASE = 'https://www.nelincs.gov.uk';
const SCHEDULE_URL = `${BASE}/refuse-collection-schedule/`;
const AJAX_URL = `${BASE}/wp-admin/admin-ajax.php`;
const TAG = 'north-east-lincolnshire';

export interface NelincsAddressRow {
  address?: string | null;
  uprn?: string | number | null;
}

export interface NelincsEvent {
  title: string;
  date: string;
  /** The calendar's colour for this stream, e.g. "#15651C". */
  color: string | null;
}

function londonToday(now: Date): string {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Europe/London', year: 'numeric', month: '2-digit', day: '2-digit',
  }).formatToParts(now);
  const get = (t: string) => parts.find(p => p.type === t)?.value ?? '';
  return `${get('year')}-${get('month')}-${get('day')}`;
}

async function fetchText(url: string, accept: string): Promise<string> {
  const res = await safeFetch(url, { tag: TAG, headers: { Accept: accept } });
  if (!res) throw new Error(`North East Lincolnshire: request to ${new URL(url).host} failed`);
  if (!res.ok) throw new Error(`North East Lincolnshire HTTP ${res.status}`);
  return res.text();
}

export function extractNonce(html: string): string | null {
  const m = /nelincsSearch\s*=\s*\{[^}]*"nonce"\s*:\s*"([^"]+)"/.exec(html);
  return m ? m[1] : null;
}

const compact = (s: string) => s.replace(/\s+/g, '').toUpperCase();

export function rowsToAddresses(rows: NelincsAddressRow[], postcode: string): BinAddress[] {
  const want = compact(postcode);
  const out: BinAddress[] = [];
  const seen = new Set<string>();
  for (const r of rows) {
    const uprn = r.uprn === undefined || r.uprn === null ? '' : String(r.uprn).trim();
    if (!/^\d+$/.test(uprn) || seen.has(uprn)) continue;
    const display = (r.address ?? '').replace(/\s+/g, ' ').trim();
    // The search is free text; drop rows that name a different postcode.
    const pc = /([A-Z]{1,2}\d[A-Z\d]?\s*\d[A-Z]{2})\s*$/i.exec(display);
    if (pc && compact(pc[1]) !== want) continue;
    seen.add(uprn);
    out.push({ uprn, display, postcode });
  }
  return out;
}

function decodeEntities(s: string): string {
  return s
    .replace(/&#0*39;|&apos;/gi, "'")
    .replace(/&quot;/gi, '"')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&amp;/gi, '&');
}

/** Pull every calendar event out of the schedule page's inline script. */
export function parseScheduleEvents(html: string): NelincsEvent[] {
  const out: NelincsEvent[] = [];
  const sourceRe = /\{\s*events\s*:\s*\[([\s\S]*?)\]\s*,\s*color\s*:\s*['"]([^'"]*)['"]/g;
  const eventRe = /title\s*:\s*'((?:[^'\\]|\\.)*)'\s*,\s*start\s*:\s*'(\d{4}-\d{2}-\d{2})/g;
  let s: RegExpExecArray | null;
  while ((s = sourceRe.exec(html)) !== null) {
    const color = s[2].trim() || null;
    let e: RegExpExecArray | null;
    eventRe.lastIndex = 0;
    while ((e = eventRe.exec(s[1])) !== null) {
      out.push({ title: decodeEntities(e[1].replace(/\\(.)/g, '$1')).trim(), date: e[2], color });
    }
  }
  return out;
}

/** "#15651C" → "green". */
export function colourFromHex(hex: string | null): string | null {
  const m = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i.exec((hex ?? '').trim());
  if (!m) return null;
  const h = m[1].length === 3 ? m[1].split('').map(c => c + c).join('') : m[1];
  const [r, g, b] = [0, 2, 4].map(i => parseInt(h.slice(i, i + 2), 16));
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  if (max < 50) return 'black';
  if (max - min < 30) return max > 230 ? 'white' : 'grey';
  if (g > r && g >= b) return 'green';
  if (b > r && b > g) return 'blue';
  if (r > 150 && g > 150) return 'yellow';
  if (r >= g && r >= b) return g > 50 ? 'brown' : 'red';
  return null;
}

function binTypeFor(title: string): BinCollection['bin_type'] {
  if (/household|domestic/i.test(title)) return 'general';
  if (/cans|plastic/i.test(title)) return 'recycling';
  return inferBinType(title);
}

export function eventsToCollections(events: NelincsEvent[], now: Date = new Date()): BinCollection[] {
  const today = londonToday(now);
  const seen = new Set<string>();
  const out: BinCollection[] = [];
  for (const ev of events) {
    if (ev.date < today) continue;
    const key = `${ev.date}:${ev.title.toLowerCase()}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({
      bin_type: binTypeFor(ev.title),
      date: ev.date,
      colour: colourFromHex(ev.color) ?? 'unknown',
      frequency: 'unknown',
      notes: ev.title || undefined,
    });
  }
  return out.sort((a, b) => a.date.localeCompare(b.date));
}

export const northEastLincolnshireAdapter: BinAdapter = {
  async lookupAddresses(rawPostcode: string): Promise<BinAddress[]> {
    const postcode = normalisePostcode(rawPostcode);
    const page = await fetchText(SCHEDULE_URL, 'text/html');
    const nonce = extractNonce(page);
    if (!nonce) throw new Error('North East Lincolnshire: search nonce not found');
    const params = new URLSearchParams({ action: 'nelincs_search', nonce, q: postcode });
    const body = await fetchText(`${AJAX_URL}?${params}`, 'application/json');
    let json: { addresses?: NelincsAddressRow[] | null };
    try {
      json = JSON.parse(body);
    } catch {
      throw new Error('North East Lincolnshire: unexpected search response (not JSON)');
    }
    if (!json || typeof json !== 'object') throw new Error('North East Lincolnshire: unexpected search response');
    return Array.isArray(json.addresses) ? rowsToAddresses(json.addresses, postcode) : [];
  },

  async getCollections(address: BinAddress): Promise<BinCollection[]> {
    const uprn = String(address.uprn).trim();
    if (!/^\d+$/.test(uprn)) throw new Error('North East Lincolnshire: invalid UPRN');
    const html = await fetchText(`${SCHEDULE_URL}?uprn=${uprn}`, 'text/html');
    const notice = /class="(alert[^"]*)"[^>]*>\s*The bin collection schedule is currently unavailable/i.exec(html);
    if (notice && !/\bd-none\b/.test(notice[1])) {
      throw new Error('North East Lincolnshire: schedule unavailable (maintenance)');
    }
    if (!/eventSources/.test(html)) {
      if (/Refuse collection schedule/i.test(html)) return [];
      throw new Error('North East Lincolnshire: unexpected schedule page');
    }
    return eventsToCollections(parseScheduleEvents(html));
  },
};

export { GSS_CODE as NORTH_EAST_LINCOLNSHIRE_GSS_CODE };
