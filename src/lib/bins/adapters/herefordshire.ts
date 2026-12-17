/**
 * Herefordshire Council bin day adapter.
 * GSS: E06000019
 *
 * The council's "Check your bin collection day" page (herefordshire.gov.uk,
 * Umbraco) uses one JSON endpoint for addresses and renders the schedule
 * server-side when the page is loaded with a UPRN:
 *
 *   1. GET /umbraco/api/PostcodeLookup/GetAddresses?postcode={pc}
 *        → [{ blpu_uprn, postal_address_string, postcode, … }]
 *   2. GET /rubbish-recycling/check-bin-collection-day?blpu_uprn={uprn}
 *        → `<div id="binCollectionDetails">` with one `<h3>` per service
 *          ("General rubbish - black sacks", "Recycling - green bin") and a
 *          `<ul>` of dates such as "Monday 21 December 2026 (next collection)".
 *
 * Services the household doesn't use (e.g. unsubscribed garden waste) have a
 * heading but no dates, so they simply contribute nothing.
 */

import type { BinAdapter } from './base';
import type { BinAddress, BinCollection } from '../types';
import { normalisePostcode, parseUkDate, safeFetch } from '../parsing';
import { londonDateKey } from '../collection-time';

const GSS_CODE = 'E06000019';
const BASE = 'https://www.herefordshire.gov.uk';
const ADDRESS_URL = `${BASE}/umbraco/api/PostcodeLookup/GetAddresses`;
const PAGE_URL = `${BASE}/rubbish-recycling/check-bin-collection-day`;
const TAG = 'herefordshire';

export interface HerefordshireAddressRow {
  blpu_uprn?: string | number;
  postal_address_string?: string;
  postcode?: string;
}

export function herefordshireRowsToAddresses(rows: HerefordshireAddressRow[], postcode: string): BinAddress[] {
  const seen = new Set<string>();
  const out: BinAddress[] = [];
  for (const r of rows) {
    const uprn = String(r.blpu_uprn ?? '').trim();
    const display = String(r.postal_address_string ?? '').replace(/\s+/g, ' ').trim();
    if (!/^\d+$/.test(uprn) || !display || seen.has(uprn)) continue;
    seen.add(uprn);
    out.push({ uprn, display, postcode: r.postcode?.trim() || postcode });
  }
  return out;
}

function text(html: string): string {
  return html
    .replace(/<[^>]*>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/\s+/g, ' ')
    .trim();
}

const COLOUR_WORDS = /\b(black|green|blue|brown|grey|gray|purple|red|white|clear|silver)\b/i;

function binTypeFor(heading: string): BinCollection['bin_type'] {
  if (/food/i.test(heading)) return 'food';
  if (/garden/i.test(heading)) return 'garden';
  if (/glass/i.test(heading)) return 'glass';
  if (/recycl/i.test(heading)) return 'recycling';
  if (/rubbish|general|refuse|residual/i.test(heading)) return 'general';
  return 'other';
}

/** The colour the council names in the heading ("Recycling - green bin"). */
function colourFor(heading: string, type: BinCollection['bin_type']): string {
  const named = COLOUR_WORDS.exec(heading)?.[1]?.toLowerCase();
  if (named) return named === 'gray' ? 'grey' : named;
  if (type === 'general') return 'black';
  if (type === 'recycling') return 'green';
  return 'unknown';
}

/** Read the schedule block. Returns null when the page has no such block. */
export function parseHerefordshirePage(html: string, now: Date = new Date()): BinCollection[] | null {
  const start = html.indexOf('id="binCollectionDetails"');
  if (start < 0) return null;
  // The block is followed directly by the page's binCollection.js <script>.
  const end = html.indexOf('<script', start);
  const block = html.slice(start, end > start ? end : start + 20_000);
  const today = londonDateKey(now);
  const seen = new Set<string>();
  const out: BinCollection[] = [];
  const sectionRe = /<h3\b[^>]*>([\s\S]*?)<\/h3>([\s\S]*?)(?=<h3\b|$)/gi;
  let m: RegExpExecArray | null;
  while ((m = sectionRe.exec(block))) {
    const heading = text(m[1]);
    if (!heading || /calendar|more information|christmas/i.test(heading)) continue;
    const bin_type = binTypeFor(heading);
    const list = /<ul\b[^>]*>([\s\S]*?)<\/ul>/i.exec(m[2])?.[1] ?? '';
    for (const li of list.matchAll(/<li\b[^>]*>([\s\S]*?)<\/li>/gi)) {
      const raw = text(li[1]).replace(/\(.*?\)/g, '').trim();
      const date = parseUkDate(raw, now);
      if (!date || date < today) continue;
      const key = `${date}:${bin_type}`;
      if (seen.has(key)) continue;
      seen.add(key);
      out.push({
        bin_type,
        date,
        colour: colourFor(heading, bin_type),
        frequency: 'fortnightly',
        notes: heading,
      });
    }
  }
  return out.sort((a, b) => a.date.localeCompare(b.date));
}

export const herefordshireAdapter: BinAdapter = {
  async lookupAddresses(rawPostcode: string): Promise<BinAddress[]> {
    const postcode = normalisePostcode(rawPostcode);
    const res = await safeFetch(`${ADDRESS_URL}?${new URLSearchParams({ postcode })}`, {
      tag: TAG,
      headers: { Accept: 'application/json' },
    });
    if (!res) throw new Error('Herefordshire: address request failed');
    if (!res.ok) throw new Error(`Herefordshire: address HTTP ${res.status}`);
    const rows = (await res.json()) as unknown;
    if (!Array.isArray(rows)) throw new Error('Herefordshire: unexpected address response');
    return herefordshireRowsToAddresses(rows as HerefordshireAddressRow[], postcode);
  },

  async getCollections(address: BinAddress): Promise<BinCollection[]> {
    const res = await safeFetch(`${PAGE_URL}?${new URLSearchParams({ blpu_uprn: address.uprn })}`, {
      tag: TAG,
      headers: { Accept: 'text/html' },
    });
    if (!res) throw new Error('Herefordshire: collection request failed');
    if (!res.ok) throw new Error(`Herefordshire: collection HTTP ${res.status}`);
    const collections = parseHerefordshirePage(await res.text());
    if (collections === null) throw new Error('Herefordshire: no collection block on page');
    return collections;
  },
};

export { GSS_CODE as HEREFORDSHIRE_GSS_CODE };
