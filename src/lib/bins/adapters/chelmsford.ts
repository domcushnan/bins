/**
 * Chelmsford City Council bin day adapter.
 * GSS: E07000070
 *
 * Chelmsford publishes kerbside collections by round ("Thursday A" and so on)
 * rather than per property. Its "check your kerbside collection day" page is a
 * plain server-rendered directory search, no browser needed:
 *
 *   1. GET /bins-and-recycling/check-your-kerbside-collection-day/
 *        → the search form; its id is `search-{blockId}` and the keyword field
 *          is `{blockId}_keyword`
 *   2. GET the same page with `?{blockId}_keyword={postcode}`
 *        → one <details> per property: the address, and a link to the round's
 *          calendar page under /check-your-collection-day/{round-slug}/
 *   3. GET /bins-and-recycling/check-your-collection-day/{round-slug}/
 *        → upcoming dates as "<h2>Month YYYY</h2><ul><li>Weekday D Month:
 *          food waste, black bin, green box, card sack</li>…"
 *
 * Results are paged 20 at a time (`{blockId}_page=N`). Many properties
 * currently show "unable to display" instead of a round while the council
 * updates its routes; those come back with an empty schedule.
 *
 * The council exposes no UPRN, so our address id is `{round-slug}#{n}` (n is
 * the property's position in the search results, only there to keep ids
 * distinct). Properties with no round (communal bins) get `none#{n}` and an
 * empty schedule.
 */

import type { BinAdapter } from './base';
import type { BinAddress, BinCollection } from '../types';
import { londonDateKey } from '../collection-time';
import { normalisePostcode, redactUrl, safeFetch } from '../parsing';

const GSS_CODE = 'E07000070';
const ORIGIN = 'https://www.chelmsford.gov.uk';
const SEARCH_URL = `${ORIGIN}/bins-and-recycling/check-your-kerbside-collection-day/`;
const ROUND_BASE = `${ORIGIN}/bins-and-recycling/check-your-collection-day/`;
const DEFAULT_BLOCK_ID = '14532';
const TAG = 'chelmsford';
const NO_ROUND = 'none';
/** Results come 20 to a page; a postcode rarely needs more than a few. */
const MAX_PAGES = 10;

const MONTHS: Record<string, number> = {
  january: 1, february: 2, march: 3, april: 4, may: 5, june: 6,
  july: 7, august: 8, september: 9, october: 10, november: 11, december: 12,
};

/** Each item the calendar names, in the council's words. */
const ITEM_TYPES: ReadonlyArray<readonly [RegExp, BinCollection['bin_type'], string]> = [
  [/food/i, 'food', 'unknown'],
  [/black\s+bin|black\s+sack/i, 'general', 'black'],
  [/brown\s+bin|garden/i, 'garden', 'brown'],
  [/green\s+box|glass/i, 'glass', 'green'],
  [/card|paper|plastic|carton|recycl/i, 'recycling', 'unknown'],
];

function decodeEntities(s: string): string {
  return s
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&#39;|&#x27;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>');
}

function textOf(html: string): string {
  return decodeEntities(html.replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim();
}

async function getHtml(url: string): Promise<string> {
  const res = await safeFetch(url, { headers: { Accept: 'text/html' }, tag: TAG });
  if (!res) throw new Error(`Chelmsford site unreachable (${redactUrl(url)})`);
  if (!res.ok) throw new Error(`Chelmsford site HTTP ${res.status} (${redactUrl(url)})`);
  return res.text();
}

/** The directory search block id, read from the form so a site rebuild doesn't break us. */
export function findBlockId(html: string): string | null {
  const m = /<form[^>]*id="search-(\d+)"/.exec(html) ?? /name="(\d+)_keyword"/.exec(html);
  return m ? m[1] : null;
}

/** Round slug from a calendar link, e.g. "thursday-a-collection-calendar". */
function roundSlugFrom(href: string): string | null {
  const m = /\/check-your-collection-day\/([a-z0-9-]+)\/?(?:[?#].*)?$/i.exec(href);
  return m ? m[1].toLowerCase() : null;
}

export function parseSearchResults(html: string, postcode: string, startIndex = 0): BinAddress[] {
  const out: BinAddress[] = [];
  const items = html
    .split(/<details\b/i)
    .slice(1)
    .filter(chunk => /^[^>]*directories-accordion/i.test(chunk));
  items.forEach((chunk, n) => {
    const body = chunk.split(/<\/details>/i)[0];
    const summary = /<summary[^>]*>([\s\S]*?)<\/summary>/i.exec(body);
    const display = summary ? textOf(summary[1]) : '';
    if (!display) return;
    let slug: string | null = null;
    for (const m of body.matchAll(/href="([^"]+)"/gi)) {
      slug = roundSlugFrom(decodeEntities(m[1]));
      if (slug) break;
    }
    out.push({ uprn: `${slug ?? NO_ROUND}#${startIndex + n}`, display, postcode });
  });
  return out;
}

function addCollection(
  map: Map<string, BinCollection>,
  date: string,
  bin_type: BinCollection['bin_type'],
  colour: string,
  label: string,
) {
  const key = `${date}:${bin_type}`;
  const existing = map.get(key);
  if (existing) {
    if (!existing.notes?.toLowerCase().includes(label.toLowerCase())) {
      existing.notes = existing.notes ? `${existing.notes}, ${label}` : label;
    }
    return;
  }
  map.set(key, { bin_type, date, colour, frequency: 'unknown', notes: label });
}

/** Parse a round's calendar page into upcoming collections. */
export function parseRoundCalendar(html: string, now: Date = new Date()): BinCollection[] {
  const today = londonDateKey(now);
  const found = new Map<string, BinCollection>();
  // Walk headings and list items in document order so each date takes the
  // year of the month heading above it.
  const tokens = html.matchAll(/<h2[^>]*>([\s\S]*?)<\/h2>|<li[^>]*>([\s\S]*?)<\/li>/gi);
  let year: number | null = null;
  let headingMonth: number | null = null;
  for (const t of tokens) {
    if (t[1] !== undefined) {
      const h = /^([A-Za-z]+)\s+(\d{4})$/.exec(textOf(t[1]));
      if (h && MONTHS[h[1].toLowerCase()]) {
        headingMonth = MONTHS[h[1].toLowerCase()];
        year = Number(h[2]);
      }
      continue;
    }
    if (year === null || headingMonth === null) continue;
    const line = /^(?:[A-Za-z]+\s+)?(\d{1,2})(?:st|nd|rd|th)?\s+([A-Za-z]+)\s*:\s*(.+)$/.exec(textOf(t[2] ?? ''));
    if (!line) continue;
    const month = MONTHS[line[2].toLowerCase()];
    if (!month) continue;
    // A moved collection can spill into the next month under the old heading.
    const y = month < headingMonth && headingMonth - month > 6 ? year + 1 : year;
    const day = Number(line[1]);
    const d = new Date(Date.UTC(y, month - 1, day));
    if (d.getUTCMonth() !== month - 1 || d.getUTCDate() !== day) continue;
    const date = d.toISOString().slice(0, 10);
    if (date < today) continue;
    for (const raw of line[3].split(',')) {
      const label = raw.trim().replace(/\.$/, '');
      if (!label) continue;
      const match = ITEM_TYPES.find(([re]) => re.test(label));
      const [, bin_type, colour] = match ?? [null, 'other' as const, 'unknown'];
      addCollection(found, date, bin_type, colour, label);
    }
  }
  return [...found.values()].sort((a, b) => a.date.localeCompare(b.date) || a.bin_type.localeCompare(b.bin_type));
}

/** True when the results page links to the given page number. */
export function hasPage(html: string, blockId: string, page: number): boolean {
  return new RegExp(`[?&;]${blockId}_page=${page}\\b`).test(html);
}

export const chelmsfordAdapter: BinAdapter = {
  async lookupAddresses(rawPostcode: string): Promise<BinAddress[]> {
    const postcode = normalisePostcode(rawPostcode);
    const form = await getHtml(SEARCH_URL);
    const blockId = findBlockId(form) ?? DEFAULT_BLOCK_ID;
    const base = `${SEARCH_URL}?${encodeURIComponent(`${blockId}_keyword`)}=${encodeURIComponent(postcode)}`;
    const out: BinAddress[] = [];
    for (let page = 1; page <= MAX_PAGES; page++) {
      const html = await getHtml(page === 1 ? base : `${base}&${blockId}_page=${page}`);
      if (!html.includes('directories-search')) throw new Error('Chelmsford search: unexpected page');
      out.push(...parseSearchResults(html, postcode, out.length));
      if (!hasPage(html, blockId, page + 1)) break;
    }
    return out;
  },

  async getCollections(address: BinAddress): Promise<BinCollection[]> {
    const slug = String(address.uprn).split('#')[0];
    if (slug === NO_ROUND) return [];
    if (!/^[a-z0-9-]+$/.test(slug)) throw new Error('Chelmsford: invalid round id');
    const html = await getHtml(`${ROUND_BASE}${slug}/`);
    if (!/<h2[^>]*>\s*[A-Za-z]+\s+\d{4}\s*<\/h2>/i.test(html)) {
      throw new Error('Chelmsford round calendar: no dated months found');
    }
    return parseRoundCalendar(html);
  },
};

export { GSS_CODE as CHELMSFORD_GSS_CODE };
