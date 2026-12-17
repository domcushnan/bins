/**
 * Salford City Council bin day adapter.
 * GSS: E08000006
 *
 * How the council's own "Bin collection days" page works
 * (www.salford.gov.uk/bins-and-recycling/bin-collection-days/):
 *
 *   1. The page sets an ASP.NET antiforgery cookie and carries the matching
 *      token in a hidden `__RequestVerificationToken` input.
 *   2. Its search4Address() script POSTs `QueryStr=<postcode>` to
 *      /umbraco/api/SalfordAPI/AddressSearch with the token in a
 *      `RequestVerificationToken` header (plus the cookie). The reply is
 *      text/plain JSON: { result: 'success', count, query, addresses: [{ uprn, address }] }.
 *   3. Each address links to /bin-collection-days/your-bin-collections/?UPRN=…,
 *      a plain GET page listing "Your further collections" per stream, which
 *      in turn links to an iCalendar feed:
 *      /umbraco/api/salfordapi/GetBinCollectionsICS/?UPRN=… (about six months).
 *
 * getCollections reads the iCalendar feed and falls back to the results
 * page if the feed has no events. Neither needs the session.
 *
 * Bins: black = domestic waste, blue = paper and card, brown = bottles and
 * cans, pink lid (or outdoor caddy) = food and garden waste.
 */

import type { BinAdapter } from './base';
import type { BinAddress, BinCollection } from '../types';
import { normalisePostcode, parseUkDate, safeFetch } from '../parsing';

const GSS_CODE = 'E08000006';
const ORIGIN = 'https://www.salford.gov.uk';
const SEARCH_PAGE = `${ORIGIN}/bins-and-recycling/bin-collection-days/`;
const ADDRESS_API = `${ORIGIN}/umbraco/api/SalfordAPI/AddressSearch`;
const RESULTS_PAGE = `${ORIGIN}/bins-and-recycling/bin-collection-days/your-bin-collections/`;
const ICS_URL = `${ORIGIN}/umbraco/api/salfordapi/GetBinCollectionsICS/`;
const TAG = 'salford';

interface SalfordSearchReply {
  result?: string;
  count?: string | number;
  addresses?: Array<{ uprn?: string | number; address?: string }>;
}

interface StreamInfo {
  bin_type: BinCollection['bin_type'];
  colour: string;
  notes: string;
}

/** Map an iCal SUMMARY/DESCRIPTION or a results-page heading to a bin. */
export function salfordStream(text: string): StreamInfo | null {
  const t = text.toLowerCase();
  if (/pink|food|garden/.test(t)) {
    return { bin_type: 'garden', colour: 'pink', notes: 'Food and garden waste (pink lidded bin)' };
  }
  if (/blue|paper|card/.test(t)) {
    return { bin_type: 'recycling', colour: 'blue', notes: 'Paper and card (blue bin)' };
  }
  if (/brown|bottle|\bcans?\b/.test(t)) {
    return { bin_type: 'recycling', colour: 'brown', notes: 'Bottles and cans (brown bin)' };
  }
  if (/black|domestic|general|refuse/.test(t)) {
    return { bin_type: 'general', colour: 'black', notes: 'Domestic waste (black bin)' };
  }
  return null;
}

function todayKey(now: Date): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Europe/London', year: 'numeric', month: '2-digit', day: '2-digit',
  }).format(now);
}

function finish(items: Array<{ date: string; stream: StreamInfo }>, now: Date): BinCollection[] {
  const today = todayKey(now);
  const seen = new Set<string>();
  const out: BinCollection[] = [];
  for (const { date, stream } of items) {
    if (date < today) continue;
    // Blue and brown are both recycling and can share a date: key on colour.
    const key = `${date}:${stream.colour}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ bin_type: stream.bin_type, date, colour: stream.colour, frequency: 'unknown', notes: stream.notes });
  }
  return out.sort((a, b) => a.date.localeCompare(b.date) || a.colour.localeCompare(b.colour));
}

/** Parse the council's iCalendar feed. Tolerates "DTSTART; VALUE = DATE:…". */
export function parseSalfordIcs(ics: string, now: Date = new Date()): BinCollection[] {
  if (!/BEGIN:VCALENDAR/.test(ics)) return [];
  const unfolded = ics.replace(/\r\n/g, '\n').replace(/\n[ \t]/g, '');
  const items: Array<{ date: string; stream: StreamInfo }> = [];
  for (const block of unfolded.split('BEGIN:VEVENT').slice(1)) {
    const body = block.split('END:VEVENT')[0];
    const start = /^DTSTART[^:\n]*:\s*(\d{4})(\d{2})(\d{2})/m.exec(body);
    if (!start) continue;
    const summary = /^SUMMARY[^:\n]*:(.*)$/m.exec(body)?.[1] ?? '';
    const description = /^DESCRIPTION[^:\n]*:(.*)$/m.exec(body)?.[1] ?? '';
    const stream = salfordStream(summary) ?? salfordStream(description);
    if (!stream) continue;
    items.push({ date: `${start[1]}-${start[2]}-${start[3]}`, stream });
  }
  return finish(items, now);
}

const strip = (s: string) => s.replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ').trim();

/** Parse the "Your further collections" lists on the results page. */
export function parseSalfordResultsPage(html: string, now: Date = new Date()): BinCollection[] {
  const at = html.indexOf('Your further collections');
  if (at < 0) return [];
  const section = html.slice(at);
  const items: Array<{ date: string; stream: StreamInfo }> = [];
  const groupRe = /<strong>([\s\S]*?)<\/strong>[\s\S]*?<ul>([\s\S]*?)<\/ul>/gi;
  let g: RegExpExecArray | null;
  while ((g = groupRe.exec(section)) !== null) {
    const stream = salfordStream(strip(g[1]));
    if (!stream) continue;
    for (const li of g[2].matchAll(/<li[^>]*>([\s\S]*?)<\/li>/gi)) {
      const date = parseUkDate(strip(li[1]), now);
      if (date) items.push({ date, stream });
    }
  }
  return finish(items, now);
}

/** "12 EXAMPLE ROAD, SALFORD, M6 6ZZ" → "12 Example Road, Salford, M6 6ZZ", as the site shows it. */
export function formatSalfordAddress(raw: string): string {
  const parts = raw.split(',').map(p => p.trim()).filter(Boolean);
  if (parts.length === 0) return '';
  const last = parts.pop()!;
  const titled = parts.map(p => p.toLowerCase().replace(/(^|[\s\-'(/])([a-z])/g, (_, a, b) => a + b.toUpperCase()));
  return [...titled, last.toUpperCase()].join(', ');
}

export function parseSalfordAddresses(text: string, postcode: string): BinAddress[] {
  let data: unknown;
  try { data = JSON.parse(text); } catch { return []; }
  // Guard against a double-encoded reply.
  if (typeof data === 'string') {
    try { data = JSON.parse(data); } catch { return []; }
  }
  const reply = data as SalfordSearchReply;
  if (!reply || reply.result !== 'success' || !Array.isArray(reply.addresses)) return [];
  const seen = new Set<string>();
  const out: BinAddress[] = [];
  for (const a of reply.addresses) {
    const uprn = String(a?.uprn ?? '').trim();
    const raw = String(a?.address ?? '').trim();
    if (!/^\d+$/.test(uprn) || !raw || seen.has(uprn)) continue;
    seen.add(uprn);
    out.push({ uprn, display: formatSalfordAddress(raw), postcode });
  }
  return out;
}

function cookiesFrom(res: Response): string {
  const list = typeof res.headers.getSetCookie === 'function'
    ? res.headers.getSetCookie()
    : [res.headers.get('set-cookie') ?? ''].filter(Boolean);
  return list.map(c => c.split(';')[0].trim()).filter(c => c.includes('=')).join('; ');
}

function extractToken(html: string): string | null {
  const m =
    /name="__RequestVerificationToken"[^>]*value="([^"]+)"/.exec(html) ??
    /value="([^"]+)"[^>]*name="__RequestVerificationToken"/.exec(html);
  return m ? m[1] : null;
}

export const salfordAdapter: BinAdapter = {
  async lookupAddresses(rawPostcode: string): Promise<BinAddress[]> {
    const postcode = normalisePostcode(rawPostcode);

    const page = await safeFetch(SEARCH_PAGE, { tag: TAG, headers: { Accept: 'text/html' } });
    if (!page || !page.ok) throw new Error(`Salford search page unavailable${page ? ` (HTTP ${page.status})` : ''}`);
    const cookie = cookiesFrom(page);
    const token = extractToken(await page.text());
    if (!token) throw new Error('Salford search page: no form token');

    const headers: Record<string, string> = {
      'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8',
      'X-Requested-With': 'XMLHttpRequest',
      Accept: 'application/json, text/plain, */*',
      RequestVerificationToken: token,
      Referer: SEARCH_PAGE,
    };
    if (cookie) headers.Cookie = cookie;

    const res = await safeFetch(ADDRESS_API, {
      tag: TAG,
      method: 'POST',
      headers,
      body: new URLSearchParams({ QueryStr: postcode }).toString(),
    });
    if (!res || !res.ok) throw new Error(`Salford address search failed${res ? ` (HTTP ${res.status})` : ''}`);
    return parseSalfordAddresses(await res.text(), postcode);
  },

  async getCollections(address: BinAddress): Promise<BinCollection[]> {
    const uprn = String(address.uprn).trim();
    if (!/^\d+$/.test(uprn)) return [];
    const query = `?UPRN=${encodeURIComponent(uprn)}`;

    const ics = await safeFetch(`${ICS_URL}${query}`, { tag: TAG, headers: { Accept: 'text/calendar, */*' } });
    if (ics?.ok) {
      const fromIcs = parseSalfordIcs(await ics.text());
      if (fromIcs.length) return fromIcs;
    }

    const page = await safeFetch(`${RESULTS_PAGE}${query}`, { tag: TAG, headers: { Accept: 'text/html' } });
    if (!page || !page.ok) {
      if (ics?.ok) return [];
      throw new Error(`Salford collections unavailable${page ? ` (HTTP ${page.status})` : ''}`);
    }
    return parseSalfordResultsPage(await page.text());
  },
};

export { GSS_CODE as SALFORD_GSS_CODE };
