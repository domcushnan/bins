/**
 * Borough Council of King's Lynn and West Norfolk bin day adapter.
 * GSS: E07000146
 *
 * The council's "bins and recycling collection dates" page reads the chosen
 * property from a `bcklwn_uprn` cookie. Picking a property is a small PHP
 * session flow on www.west-norfolk.gov.uk:
 *
 *   1. POST /site/custom_scripts/mynearest/set/results.php  (address=<postcode>)
 *      → HTML fragment listing the matches as `send_address2(<n>)` links,
 *        where <n> is an index into the PHP session
 *   2. GET  /site/custom_scripts/mynearest/set/index.php?id=<n>
 *      → 302 that sets `bcklwn_uprn=<12-digit UPRN>`
 *   3. GET  /info/20174/bins_and_recycling_collection_dates with that cookie
 *      → `.bin_date_container` blocks: an h3 date plus one bin image per bin
 *
 * Step 2 is repeated for each match so addresses carry their real UPRN.
 * Nothing is saved on the council's side; the "selection" is only a cookie.
 */

import { load } from 'cheerio';
import type { BinAdapter } from './base';
import type { BinAddress, BinCollection } from '../types';
import {
  assertNotBlocked,
  dedupeCollections,
  normalisePostcode,
  parseUkDate,
  redactUrl,
  safeFetch,
} from '../parsing';
import { londonToday } from './_localgov-strict';

const GSS_CODE = 'E07000146';
const ORIGIN = 'https://www.west-norfolk.gov.uk';
const RESULTS_URL = `${ORIGIN}/site/custom_scripts/mynearest/set/results.php`;
const SELECT_URL = `${ORIGIN}/site/custom_scripts/mynearest/set/index.php`;
const DATES_URL = `${ORIGIN}/info/20174/bins_and_recycling_collection_dates`;
const TAG = "King's Lynn and West Norfolk";
const CONCURRENCY = 6;

export interface KlMatch {
  index: string;
  display: string;
}

/** The session-indexed matches in the results fragment. */
export function parseKlMatches(html: string): KlMatch[] {
  const $ = load(html);
  const out: KlMatch[] = [];
  const seen = new Set<string>();
  $('a[onclick*="send_address2"]').each((_, el) => {
    const index = /send_address2\(\s*(\d+)/.exec($(el).attr('onclick') ?? '')?.[1];
    const display = $(el).text().replace(/\s+/g, ' ').trim();
    if (!index || !display || seen.has(index)) return;
    seen.add(index);
    out.push({ index, display });
  });
  return out;
}

function sessionCookie(res: Response): string {
  const list = typeof res.headers.getSetCookie === 'function' ? res.headers.getSetCookie() : [];
  return list.map(c => c.split(';')[0].trim()).filter(Boolean).join('; ');
}

function uprnFromSelect(res: Response): string | null {
  const list = typeof res.headers.getSetCookie === 'function' ? res.headers.getSetCookie() : [];
  for (const c of list) {
    const m = /^bcklwn_uprn=(\d{4,12})\b/.exec(c.trim());
    if (m) return String(Number(m[1]));
  }
  return null;
}

function binTypeFor(label: string): BinCollection['bin_type'] {
  if (/garden|brown/i.test(label)) return 'garden';
  if (/food/i.test(label)) return 'food';
  if (/green|recycl/i.test(label)) return 'recycling';
  if (/black|general|rubbish|refuse/i.test(label)) return 'general';
  return 'other';
}

/**
 * Parse the collection-dates page. Throws when the page has no dates section
 * at all (the property was not recognised, or the layout changed).
 */
export function parseKlCollections(html: string, now: Date = new Date()): BinCollection[] {
  const $ = load(html);
  const containers = $('.bin_date_container');
  if (!containers.length && !$('.bin_master_dates_container').length) {
    // A recognised property with no bin round (e.g. commercial premises) gets
    // the page's location panel but no dates section.
    if (/Displaying information near/i.test(html)) return [];
    throw new Error(`${TAG} bins: unexpected collection page`);
  }
  const today = londonToday(now);
  const out: BinCollection[] = [];
  containers.each((_, el) => {
    const heading = $(el).find('h3').first().text().replace(/:\s*$/, '').trim();
    const date = parseUkDate(heading.replace(/^[A-Za-z]+\s+/, ''), now);
    if (!date || date < today) return;
    const note = $(el).find('small').text().replace(/[()]/g, '').trim();
    $(el).find('img').each((__, img) => {
      const alt = ($(img).attr('alt') ?? '').trim();
      const href = $(img).closest('a').attr('href') ?? '';
      const label = alt || href;
      if (!label) return;
      const colour = /\b(black|green|brown|blue|grey|purple)\b/i.exec(alt)?.[1]?.toLowerCase() ?? 'unknown';
      out.push({
        bin_type: binTypeFor(`${alt} ${href}`),
        date,
        colour,
        frequency: 'fortnightly',
        notes: [alt, note].filter(Boolean).join(' – ') || undefined,
      });
    });
  });
  return dedupeCollections(out).sort((a, b) => a.date.localeCompare(b.date));
}

async function mapLimited<T, R>(items: T[], limit: number, fn: (item: T) => Promise<R>): Promise<R[]> {
  const out = new Array<R>(items.length);
  let next = 0;
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (next < items.length) {
      const i = next++;
      out[i] = await fn(items[i]);
    }
  });
  await Promise.all(workers);
  return out;
}

export const kingsLynnWestNorfolkAdapter: BinAdapter = {
  async lookupAddresses(rawPostcode: string): Promise<BinAddress[]> {
    const postcode = normalisePostcode(rawPostcode);
    const res = await safeFetch(RESULTS_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ address: postcode, validcheck: 'true' }).toString(),
      tag: 'kings-lynn',
    });
    const body = res ? await res.text() : null;
    assertNotBlocked(res, body, TAG);
    if (!res!.ok || body === null) throw new Error(`${TAG} address lookup HTTP ${res!.status}`);

    const matches = parseKlMatches(body);
    if (!matches.length) {
      if (/could not identify your address/i.test(body)) return [];
      throw new Error(`${TAG} address lookup: unexpected response`);
    }

    const cookie = sessionCookie(res!);
    const resolved = await mapLimited(matches, CONCURRENCY, async (m) => {
      const url = `${SELECT_URL}?id=${encodeURIComponent(m.index)}`;
      const sel = await safeFetch(url, {
        headers: cookie ? { Cookie: cookie } : {},
        redirect: 'manual',
        tag: 'kings-lynn',
      });
      assertNotBlocked(sel, null, TAG);
      const uprn = uprnFromSelect(sel!);
      await sel!.body?.cancel();
      if (!uprn) throw new Error(`${TAG} address select gave no property (${redactUrl(url)})`);
      return { uprn, display: m.display, postcode };
    });

    const seen = new Set<string>();
    return resolved.filter(a => !seen.has(a.uprn) && seen.add(a.uprn));
  },

  async getCollections(address: BinAddress): Promise<BinCollection[]> {
    if (!/^\d{1,12}$/.test(address.uprn)) throw new Error(`${TAG}: invalid UPRN`);
    const res = await safeFetch(DATES_URL, {
      headers: { Cookie: `bcklwn_uprn=${address.uprn.padStart(12, '0')}` },
      tag: 'kings-lynn',
    });
    if (!res) throw new Error(`${TAG} collection page did not answer`);
    if (!res.ok) throw new Error(`${TAG} collection page HTTP ${res.status}`);
    return parseKlCollections(await res.text());
  },
};

export { GSS_CODE as KINGS_LYNN_WEST_NORFOLK_GSS_CODE };
