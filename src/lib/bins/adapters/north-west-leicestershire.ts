/**
 * North West Leicestershire District Council bin day adapter.
 * GSS: E07000134
 *
 * The council's "my.nwleics.gov.uk" location service drives the lookup:
 *
 *   1. GET /data/ac/addresses.json?term=<postcode>
 *      → JSON [{ label, value: "nwl<UPRN>" }] for the address autocomplete
 *   2. GET /location?put=nwl<UPRN>&rememberme=0&redirect=/
 *      → 302 that sets the chosen location in the visitor's session cookie
 *   3. GET /  (with that cookie)
 *      → the home page, whose "Refuse Collection Dates" module lists the next
 *        few collections as "Tue 22nd Dec" + bin name
 *
 * Choosing a location only sets session state for this visitor; rememberme=0
 * keeps it out of a long-lived cookie. Nothing is saved on the council's side.
 */

import type { BinAdapter } from './base';
import type { BinAddress, BinCollection } from '../types';
import {
  assertNotBlocked,
  inferBinType,
  normalisePostcode,
  parseUkDate,
  redactUrl,
  safeFetch,
} from '../parsing';

const BASE_URL = 'https://my.nwleics.gov.uk';
const TAG = 'North West Leicestershire';
const ID_PREFIX = 'nwl';

interface NwlSuggestion {
  label?: string;
  value?: string;
}

function decodeEntities(s: string): string {
  return s
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)))
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&');
}

function londonToday(now: Date): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Europe/London', year: 'numeric', month: '2-digit', day: '2-digit',
  }).format(now);
}

/** Map the autocomplete suggestions to addresses, keeping the numeric UPRN. */
export function parseNwlAddresses(data: unknown, postcode: string): BinAddress[] {
  if (!Array.isArray(data)) throw new Error(`${TAG}: unexpected address response`);
  const out: BinAddress[] = [];
  const seen = new Set<string>();
  for (const item of data as NwlSuggestion[]) {
    const value = String(item?.value ?? '');
    const m = /^nwl(\d+)$/i.exec(value);
    const label = String(item?.label ?? '').trim();
    if (!m || !label || seen.has(m[1])) continue;
    seen.add(m[1]);
    out.push({ uprn: m[1], display: label, postcode });
  }
  return out;
}

const NWL_TYPES: ReadonlyArray<readonly [RegExp, BinCollection['bin_type'], string]> = [
  [/food/i, 'food', 'unknown'],
  [/garden/i, 'garden', 'brown'],
  [/red box/i, 'recycling', 'red'],
  [/yellow bag/i, 'recycling', 'yellow'],
  [/blue bag/i, 'recycling', 'blue'],
  [/purple bag/i, 'recycling', 'purple'],
  [/refuse/i, 'general', 'black'],
];

function classify(name: string): { bin_type: BinCollection['bin_type']; colour: string } {
  for (const [re, bin_type, colour] of NWL_TYPES) {
    if (re.test(name)) return { bin_type, colour };
  }
  return { bin_type: inferBinType(name), colour: 'unknown' };
}

/**
 * Read the "Refuse Collection Dates" list. Several recycling containers share
 * a day, so they are merged into one entry whose notes name each container.
 */
export function parseNwlCollections(html: string, now: Date = new Date()): BinCollection[] {
  const start = html.search(/class="module refusecollectiondates"/i);
  if (start < 0) return [];
  const end = html.indexOf('</ul>', start);
  const section = html.slice(start, end < 0 ? undefined : end);
  const today = londonToday(now);
  const merged = new Map<string, BinCollection>();
  const re = /<li[^>]*>\s*<strong[^>]*class="date"[^>]*>([^<]+)<\/strong>\s*<a[^>]*>([^<]+)<\/a>/gi;
  let m: RegExpExecArray | null;
  while ((m = re.exec(section))) {
    const date = parseUkDate(decodeEntities(m[1]).trim(), now);
    const name = decodeEntities(m[2]).trim();
    if (!date || date < today || !name) continue;
    const { bin_type, colour } = classify(name);
    const key = `${date}:${bin_type}`;
    const existing = merged.get(key);
    if (existing) {
      if (!existing.notes?.split(', ').includes(name)) {
        existing.notes = existing.notes ? `${existing.notes}, ${name}` : name;
        if (existing.colour !== colour) existing.colour = 'mixed';
      }
      continue;
    }
    merged.set(key, { bin_type, date, colour, frequency: 'unknown', notes: name });
  }
  return [...merged.values()].sort((a, b) => a.date.localeCompare(b.date));
}

function cookiesFrom(res: Response): string {
  const list = typeof res.headers.getSetCookie === 'function' ? res.headers.getSetCookie() : [];
  return list.map(c => c.split(';')[0].trim()).filter(Boolean).join('; ');
}

export const northWestLeicestershireAdapter: BinAdapter = {
  async lookupAddresses(postcode: string): Promise<BinAddress[]> {
    const pc = normalisePostcode(postcode);
    const url = `${BASE_URL}/data/ac/addresses.json?term=${encodeURIComponent(pc)}`;
    const res = await safeFetch(url, { tag: 'nw-leicestershire', headers: { Accept: 'application/json' } });
    const body = res ? await res.text() : null;
    assertNotBlocked(res, body, TAG);
    if (!res!.ok) throw new Error(`${TAG}: address search failed (HTTP ${res!.status}) at ${redactUrl(url)}`);
    let data: unknown;
    try {
      data = JSON.parse(body ?? '');
    } catch {
      throw new Error(`${TAG}: address search did not return JSON`);
    }
    return parseNwlAddresses(data, pc);
  },

  async getCollections(address: BinAddress): Promise<BinCollection[]> {
    if (!/^\d+$/.test(address.uprn)) throw new Error(`${TAG}: invalid UPRN`);
    const setUrl = `${BASE_URL}/location?put=${ID_PREFIX}${address.uprn}&rememberme=0&redirect=/`;
    const setRes = await safeFetch(setUrl, { tag: 'nw-leicestershire', redirect: 'manual' });
    if (!setRes || (setRes.status !== 302 && setRes.status !== 303 && !setRes.ok)) {
      throw new Error(`${TAG}: could not set location (HTTP ${setRes?.status ?? 'no answer'}) at ${redactUrl(setUrl)}`);
    }
    const cookie = cookiesFrom(setRes);
    if (!cookie) throw new Error(`${TAG}: location was not stored in a session`);

    const homeRes = await safeFetch(`${BASE_URL}/`, { tag: 'nw-leicestershire', headers: { Cookie: cookie } });
    if (!homeRes || !homeRes.ok) {
      throw new Error(`${TAG}: collection page failed (HTTP ${homeRes?.status ?? 'no answer'})`);
    }
    const html = await homeRes.text();
    if (!/Your location is:/i.test(html)) {
      throw new Error(`${TAG}: the location was not applied to the collection page`);
    }
    return parseNwlCollections(html);
  },
};
