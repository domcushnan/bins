/**
 * Oadby and Wigston Borough Council bin day adapter.
 * GSS: E07000135
 *
 * The council's "My Borough" site (my.oadby-wigston.gov.uk) shows bin dates
 * for a chosen property. It is plain server-rendered HTML:
 *
 *   1. GET /data/ac/addresses.json?term=<postcode>
 *        → [{ label: "<address>", value: "ow<uprn>" }]  (the search box's
 *          autocomplete feed)
 *   2. GET /location?put=ow<uprn>&rememberme=0&redirect=/
 *        → 302 with a `my_location` cookie (held only in this client; nothing
 *          is saved on the council's side)
 *   3. GET / with that cookie → the "Refuse collection dates" module:
 *        <ul class="refuse"><li><strong class="date">Wednesday 23 Dec</strong>
 *        <a class="refuse">Refuse</a></li>…</ul>
 *
 * Dates carry no year ("Today", "Friday 8 Jan"); the year is inferred.
 * Past dates (London time) are dropped.
 */

import type { BinAdapter } from './base';
import type { BinAddress, BinCollection } from '../types';
import {
  assertNotBlocked,
  dedupeCollections,
  normalisePostcode,
  parseUkDate,
  safeFetch,
} from '../parsing';
import { decodeHtmlText, londonToday } from './_localgov-strict';

export const GSS_CODE = 'E07000135';
const BASE = 'https://my.oadby-wigston.gov.uk';
const TAG = 'Oadby and Wigston';
const UPRN_PREFIX = 'ow';

/** Upper-case postcode with a single space before the inward code. */
function spacedPostcode(raw: string): string {
  const s = normalisePostcode(raw).replace(/\s+/g, '');
  return s.length > 3 ? `${s.slice(0, -3)} ${s.slice(-3)}` : s;
}

export interface OadbyWigstonSuggestion {
  label?: string;
  value?: string;
}

/** Turn the autocomplete feed into addresses. Only "ow<digits>" values are properties. */
export function parseOadbyWigstonAddresses(rows: unknown, postcode: string): BinAddress[] {
  if (!Array.isArray(rows)) throw new Error(`${TAG}: unexpected address response`);
  const out: BinAddress[] = [];
  const seen = new Set<string>();
  for (const row of rows as OadbyWigstonSuggestion[]) {
    const value = typeof row?.value === 'string' ? row.value.trim() : '';
    const m = /^ow(\d{5,})$/i.exec(value);
    if (!m || seen.has(m[1])) continue;
    seen.add(m[1]);
    const display = (row.label ?? '').replace(/\s+/g, ' ').trim();
    out.push({ uprn: m[1], display: display || value, postcode });
  }
  return out;
}

function binTypeFor(label: string, cls: string): BinCollection['bin_type'] {
  const s = `${cls} ${label}`.toLowerCase();
  if (/food/.test(s)) return 'food';
  if (/garden/.test(s)) return 'garden';
  if (/glass/.test(s)) return 'glass';
  if (/recycl/.test(s)) return 'recycling';
  if (/refuse|rubbish|general|residual/.test(s)) return 'general';
  return 'other';
}

/**
 * Read the "Refuse collection dates" list from the home page.
 * Throws when the page doesn't show a selected location.
 */
export function parseOadbyWigstonCollections(html: string, now: Date = new Date()): BinCollection[] {
  if (!/Your location is/i.test(html)) {
    throw new Error(`${TAG}: location was not set`);
  }
  const block = /<ul class="refuse">([\s\S]*?)<\/ul>/i.exec(html);
  if (!block) return [];
  const today = londonToday(now);
  const out: BinCollection[] = [];
  const itemRe = /<li[^>]*>\s*<strong class="date">([^<]+)<\/strong>\s*<a[^>]*class="([^"]*)"[^>]*>([^<]+)<\/a>/gi;
  for (const m of block[1].matchAll(itemRe)) {
    const rawDate = decodeHtmlText(m[1]).trim();
    const date = /^today$/i.test(rawDate) ? today : parseUkDate(rawDate, now);
    if (!date || date < today) continue;
    const label = decodeHtmlText(m[3]).trim();
    out.push({
      bin_type: binTypeFor(label, m[2]),
      date,
      colour: 'unknown',
      frequency: 'unknown',
      notes: label || undefined,
    });
  }
  return dedupeCollections(out).sort((a, b) => a.date.localeCompare(b.date));
}

function cookiePairs(res: Response): string[] {
  const list = typeof res.headers.getSetCookie === 'function' ? res.headers.getSetCookie() : [];
  return list.map(c => c.split(';')[0].trim()).filter(c => c.includes('='));
}

export const oadbyAndWigstonAdapter: BinAdapter = {
  async lookupAddresses(rawPostcode: string): Promise<BinAddress[]> {
    const postcode = spacedPostcode(rawPostcode);
    const url = `${BASE}/data/ac/addresses.json?${new URLSearchParams({ term: postcode })}`;
    const res = await safeFetch(url, { headers: { Accept: 'application/json' }, tag: TAG });
    const body = res ? await res.text() : null;
    assertNotBlocked(res, body, TAG);
    if (!res!.ok) throw new Error(`${TAG}: address lookup HTTP ${res!.status}`);
    let rows: unknown;
    try {
      rows = JSON.parse(body ?? '');
    } catch {
      throw new Error(`${TAG}: address lookup did not return JSON`);
    }
    return parseOadbyWigstonAddresses(rows, postcode);
  },

  async getCollections(address: BinAddress): Promise<BinCollection[]> {
    if (!/^\d+$/.test(address.uprn)) throw new Error(`${TAG}: invalid property id`);
    const put = `${BASE}/location?${new URLSearchParams({
      put: `${UPRN_PREFIX}${address.uprn}`,
      rememberme: '0',
      redirect: '/',
    })}`;
    const setRes = await safeFetch(put, { redirect: 'manual', tag: TAG });
    assertNotBlocked(setRes, null, TAG);
    if (setRes!.status < 200 || setRes!.status >= 400) {
      throw new Error(`${TAG}: set location HTTP ${setRes!.status}`);
    }
    const cookies = cookiePairs(setRes!);
    if (!cookies.some(c => c.startsWith('my_location='))) {
      throw new Error(`${TAG}: no location cookie`);
    }
    const res = await safeFetch(`${BASE}/`, { headers: { Cookie: cookies.join('; ') }, tag: TAG });
    const html = res ? await res.text() : null;
    assertNotBlocked(res, html, TAG);
    if (!res!.ok) throw new Error(`${TAG}: collections page HTTP ${res!.status}`);
    return parseOadbyWigstonCollections(html ?? '');
  },
};

