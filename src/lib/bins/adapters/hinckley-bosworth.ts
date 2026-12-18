/**
 * Hinckley & Bosworth Borough Council bin day adapter.
 * GSS: E07000132
 *
 * The council's Jadu site has a plain HTML postcode search and a per-property
 * iCalendar feed, so no session is needed:
 *
 *   1. GET /address-search?redirect=refuse&fpcode=<postcode>
 *      → a list of `/set-location?id=<property id>` links, one per address
 *   2. GET /bin-collection-feed?round=<property id>
 *      → text/calendar, one VEVENT per bin per collection day (about a year)
 *
 * The property id the site uses is what we store as the address's UPRN.
 */

import {collectionDateKey} from '../collection-time';
import type { BinAdapter } from './base';
import type { BinAddress, BinCollection } from '../types';
import {
  assertNotBlocked,
  dedupeCollections,
  inferBinType,
  normalisePostcode,
  redactUrl,
  safeFetch,
} from '../parsing';

const BASE_URL = 'https://www.hinckley-bosworth.gov.uk';
const TAG = 'Hinckley and Bosworth';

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

/** Today's date in London as YYYY-MM-DD. */
function londonToday(now: Date): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Europe/London', year: 'numeric', month: '2-digit', day: '2-digit',
  }).format(now);
}

/** Read the address links from the postcode search results page. */
export function parseHinckleyAddresses(html: string, postcode: string): BinAddress[] {
  const out: BinAddress[] = [];
  const seen = new Set<string>();
  const re = /<a[^>]+href="[^"]*\/set-location\?id=(\d+)[^"]*"[^>]*>([\s\S]*?)<\/a>/gi;
  let m: RegExpExecArray | null;
  while ((m = re.exec(html))) {
    const id = m[1];
    if (seen.has(id)) continue;
    const display = decodeEntities(m[2].replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim();
    if (!display) continue;
    seen.add(id);
    out.push({ uprn: id, display, postcode });
  }
  return out;
}

const HINCKLEY_TYPES: ReadonlyArray<readonly [RegExp, BinCollection['bin_type'], string]> = [
  [/food/i, 'food', 'unknown'],
  [/blue/i, 'recycling', 'blue'],
  [/brown|garden/i, 'garden', 'brown'],
  [/black|refuse/i, 'general', 'black'],
];

function classify(summary: string): { bin_type: BinCollection['bin_type']; colour: string } {
  for (const [re, bin_type, colour] of HINCKLEY_TYPES) {
    if (re.test(summary)) return { bin_type, colour };
  }
  return { bin_type: inferBinType(summary), colour: 'unknown' };
}

/** Turn the iCalendar feed into upcoming collections. */
export function parseHinckleyIcs(ics: string, now: Date = new Date()): BinCollection[] {
  // Properties whose street information "is not available online" (farms,
  // commercial sites and the like) get an empty feed: no schedule, not a fault.
  if (ics.trim() === '') return [];
  if (!/BEGIN:VCALENDAR/.test(ics)) {
    throw new Error(`${TAG}: collection feed was not a calendar`);
  }
  const today = londonToday(now);
  // Unfold continuation lines before reading properties.
  const text = ics.replace(/\r\n/g, '\n').replace(/\n[ \t]/g, '');
  const out: BinCollection[] = [];
  for (const block of text.split('BEGIN:VEVENT').slice(1)) {
    const body = block.split('END:VEVENT')[0];
    const start = /^DTSTART[^:\n]*:(\d{4})(\d{2})(\d{2})/m.exec(body);
    const summary = /^SUMMARY[^:\n]*:(.*)$/m.exec(body)?.[1]?.trim() ?? '';
    if (!start || !summary) continue;
    const date = `${start[1]}-${start[2]}-${start[3]}`;
    if (!collectionDateKey(date) || date < today || /^STATUS:CANCELLED\s*$/im.test(body)) continue;
    const { bin_type, colour } = classify(summary);
    out.push({
      bin_type,
      date,
      colour,
      frequency: 'unknown',
      dateSource: 'council',
      notes: summary.replace(/\\,/g, ',').replace(/\s+collection$/i, ''),
    });
  }
  return dedupeCollections(out).sort((a, b) => a.date.localeCompare(b.date));
}

export const hinckleyBosworthAdapter: BinAdapter = {
  async lookupAddresses(postcode: string): Promise<BinAddress[]> {
    const pc = normalisePostcode(postcode);
    const url = `${BASE_URL}/address-search?redirect=refuse&fpcode=${encodeURIComponent(pc)}`;
    const res = await safeFetch(url, { tag: 'hinckley-bosworth' });
    const body = res ? await res.text() : null;
    assertNotBlocked(res, body, TAG);
    if (!res!.ok) throw new Error(`${TAG}: address search failed (HTTP ${res!.status}) at ${redactUrl(url)}`);
    const html = body ?? '';
    const addresses = parseHinckleyAddresses(html, pc);
    if (addresses.length === 0 && !/fpcode|address-search/i.test(html)) {
      throw new Error(`${TAG}: unexpected address search page`);
    }
    return addresses;
  },

  async getCollections(address: BinAddress): Promise<BinCollection[]> {
    if (!/^\d+$/.test(address.uprn)) throw new Error(`${TAG}: invalid property id`);
    const url = `${BASE_URL}/bin-collection-feed?round=${address.uprn}`;
    const res = await safeFetch(url, { tag: 'hinckley-bosworth' });
    if (!res || !res.ok) {
      throw new Error(`${TAG}: collection feed failed (HTTP ${res?.status ?? 'no answer'}) at ${redactUrl(url)}`);
    }
    return parseHinckleyIcs(await res.text());
  },
};
