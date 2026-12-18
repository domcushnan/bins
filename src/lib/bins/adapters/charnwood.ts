/**
 * Charnwood Borough Council bin day adapter.
 * GSS: E07000130
 *
 * Charnwood's bin collection page sends residents to "My Charnwood"
 * (my.charnwood.gov.uk), a property-centred portal. Two plain requests:
 *
 *   1. GET /data/ac/addresses.json?term=<postcode>
 *        → JSON [{ label: "<house>, <street>, <town>", value: "cbc<uprn>" }]
 *          (the address box's own autocomplete; returns every match)
 *   2. GET /location?put=cbc<uprn>&rememberme=0&redirect=%2F
 *        → 302 that sets a `my_location` cookie; then GET / with that cookie.
 *          The home page's "Refuse Collection Dates" module lists upcoming
 *          collections as <li><strong class="date">Tue 22nd Dec</strong>
 *          <a class="recycling foodwaste">Food waste</a></li>.
 *
 * Dates carry no year, so parseUkDate places them relative to today.
 * Properties not on a waste route show a "no-results" note: we return [].
 */

import type { BinAdapter } from './base';
import type { BinAddress, BinCollection } from '../types';
import {
  dedupeCollections,
  inferBinType,
  normalisePostcode,
  parseUkDate,
  redactUrl,
  safeFetch,
} from '../parsing';

const GSS_CODE = 'E07000130';
const ORIGIN = 'https://my.charnwood.gov.uk';
const TAG = 'charnwood';
const ID_PREFIX = 'cbc';

export interface CharnwoodSuggestion {
  label?: string;
  value?: string;
}

function decodeEntities(s: string): string {
  return s
    .replace(/&nbsp;/g, ' ')
    .replace(/&quot;/g, '"')
    .replace(/&#0?39;|&#x27;|&apos;/gi, "'")
    .replace(/&amp;/g, '&');
}

function text(fragment: string): string {
  return decodeEntities(fragment.replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim();
}

function londonToday(now: Date): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Europe/London', year: 'numeric', month: '2-digit', day: '2-digit',
  }).format(now);
}

/** Portal id ("cbc123") → the UPRN we store ("123"). Other shapes pass through. */
function idToUprn(value: string): string {
  const m = /^cbc(\d+)$/i.exec(value.trim());
  return m ? m[1] : value.trim();
}

function uprnToId(uprn: string): string {
  return /^\d+$/.test(uprn) ? ID_PREFIX + uprn : uprn;
}

export function suggestionsToAddresses(rows: CharnwoodSuggestion[], postcode: string): BinAddress[] {
  const seen = new Set<string>();
  const out: BinAddress[] = [];
  for (const r of rows) {
    if (!r.value || !r.label) continue;
    const uprn = idToUprn(r.value);
    if (!uprn || seen.has(uprn)) continue;
    seen.add(uprn);
    out.push({ uprn, display: decodeEntities(r.label).trim(), postcode });
  }
  return out;
}

const COLOURS: Array<[RegExp, string]> = [
  [/food/i, 'unknown'],
  [/garden/i, 'green'],
  [/recycl/i, 'unknown'],
  [/refuse|rubbish|general/i, 'black'],
];

/**
 * Parse the "Refuse Collection Dates" module of the home page.
 * Returns null when the module is missing (unexpected page).
 */
export function parseRefuseModule(html: string, now: Date = new Date()): BinCollection[] | null {
  const start = html.indexOf('class="module refusecollectiondates"');
  if (start < 0) return null;
  const end = html.indexOf('<div class="footer', start);
  const panel = html.slice(start, end < 0 ? start + 20_000 : end);
  const today = londonToday(now);
  const out: BinCollection[] = [];
  const itemRe = /<li\b[^>]*>([\s\S]*?)<\/li>/gi;
  let m: RegExpExecArray | null;
  while ((m = itemRe.exec(panel)) !== null) {
    const dateRaw = /<strong\b[^>]*class="date"[^>]*>([\s\S]*?)<\/strong>/i.exec(m[1])?.[1];
    const link = /<a\b([^>]*)>([\s\S]*?)<\/a>/i.exec(m[1]);
    if (!dateRaw || !link) continue;
    const date = parseUkDate(text(dateRaw), now);
    if (!date || date < today) continue;
    const name = text(link[2]);
    const cls = /class="([^"]*)"/i.exec(link[1])?.[1] ?? '';
    const label = `${name} ${cls.includes('foodwaste') ? 'food' : ''}`.trim();
    const bin_type = inferBinType(label);
    out.push({
      bin_type,
      date,
      colour: COLOURS.find(([re]) => re.test(label))?.[1] ?? 'unknown',
      frequency: 'unknown',
      notes: name || undefined,
    });
  }
  return dedupeCollections(out).sort((a, b) => a.date.localeCompare(b.date));
}

/** The `my_location` cookie from the /location redirect. */
function locationCookie(res: Response): string | null {
  const list = typeof res.headers.getSetCookie === 'function'
    ? res.headers.getSetCookie()
    : (res.headers.get('set-cookie') ?? '').split(/,(?=\s*[A-Za-z0-9_]+=)/);
  for (const c of list) {
    const pair = c.split(';')[0].trim();
    if (pair.startsWith('my_location=')) return pair;
  }
  return null;
}

export const charnwoodAdapter: BinAdapter = {
  async lookupAddresses(rawPostcode: string): Promise<BinAddress[]> {
    const postcode = normalisePostcode(rawPostcode);
    const url = `${ORIGIN}/data/ac/addresses.json?${new URLSearchParams({ term: postcode })}`;
    const res = await safeFetch(url, { headers: { Accept: 'application/json' }, tag: TAG });
    if (!res) throw new Error(`Charnwood address lookup unreachable (${redactUrl(url)})`);
    if (!res.ok) throw new Error(`Charnwood address lookup HTTP ${res.status}`);
    let rows: unknown;
    try {
      rows = await res.json();
    } catch {
      throw new Error('Charnwood address lookup: response was not JSON');
    }
    if (!Array.isArray(rows)) throw new Error('Charnwood address lookup: unexpected response');
    return suggestionsToAddresses(rows as CharnwoodSuggestion[], postcode);
  },

  async getCollections(address: BinAddress): Promise<BinCollection[]> {
    const params = new URLSearchParams({ put: uprnToId(address.uprn), rememberme: '0', redirect: '/' });
    const setUrl = `${ORIGIN}/location?${params}`;
    const set = await safeFetch(setUrl, { redirect: 'manual', tag: TAG });
    if (!set) throw new Error(`Charnwood portal unreachable (${redactUrl(setUrl)})`);
    if (set.status >= 400) throw new Error(`Charnwood portal HTTP ${set.status}`);
    const cookie = locationCookie(set);
    if (!cookie) throw new Error('Charnwood portal: property was not selected');

    const page = await safeFetch(`${ORIGIN}/`, { headers: { Cookie: cookie }, tag: TAG });
    if (!page) throw new Error('Charnwood portal unreachable');
    if (!page.ok) throw new Error(`Charnwood portal HTTP ${page.status}`);
    const collections = parseRefuseModule(await page.text());
    if (collections === null) throw new Error('Charnwood portal: no refuse collection module on page');
    return collections;
  },
};

export { GSS_CODE as CHARNWOOD_GSS_CODE };
