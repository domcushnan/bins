/**
 * Blaby District Council bin day adapter.
 * GSS: E07000129
 *
 * The council's "Bin Collection Dates" service lives on my.blaby.gov.uk, a
 * small server-rendered PHP site. The chosen property is held in the PHP
 * session, so collections use a tiny cookie jar:
 *
 *   1. GET /collections?location=change&address=<postcode>
 *        → links "set-location.php?ref=<uprn>&redirect=collections", each
 *          wrapping <strong>address</strong>; "No results found" when empty
 *   2. GET /set-location.php?ref=<uprn>&redirect=collections
 *        → 302 with the PHPSESSID cookie that now holds the property
 *   3. GET /collections-all-dates (same session)
 *        → div.date_bins blocks: h3.collectiondate "8 January:" followed by
 *          a.bintype links ("Refuse", "Recycling", "Food", "Garden") whose
 *          img alt names the bin ("black bin", "green lidded bin"); a
 *          property with no domestic service says so instead
 *
 * Step 2 only stores the choice in our own short-lived session (the
 * "remember my location" cookie is left off), so the lookup is read-only.
 * The dates carry no year and run in order, so the year is rolled forward
 * whenever the month goes backwards.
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

export const BLABY_GSS_CODE = 'E07000129';

const ORIGIN = 'https://my.blaby.gov.uk';
const TAG = 'Blaby';

/** Address links from the postcode search page. Throws if the page is unrecognised. */
export function parseBlabyAddresses(html: string, postcode: string): BinAddress[] {
  const seen = new Set<string>();
  const out: BinAddress[] = [];
  const re = /<a\b[^>]*href="[^"]*set-location\.php\?ref=(\d+)[^"]*"[^>]*>([\s\S]*?)<\/a>/gi;
  for (const m of html.matchAll(re)) {
    const uprn = m[1];
    const strong = /<strong>([\s\S]*?)<\/strong>/i.exec(m[2]);
    const display = decodeHtmlText(strong ? strong[1] : m[2]).replace(/\s*,\s*/g, ', ');
    if (!display || seen.has(uprn)) continue;
    seen.add(uprn);
    out.push({ uprn, display, postcode });
  }
  if (out.length) return out;
  if (/No results found/i.test(html)) return [];
  throw new Error(`${TAG}: postcode search returned an unexpected page`);
}

function streamFor(label: string, alt: string): Pick<BinCollection, 'bin_type' | 'colour' | 'frequency'> {
  const colour = /black/i.test(alt) ? 'black' : /green/i.test(alt) ? 'green' : /brown/i.test(alt) ? 'brown' : 'unknown';
  if (/food/i.test(label)) return { bin_type: 'food', colour, frequency: 'weekly' };
  if (/garden/i.test(label)) return { bin_type: 'garden', colour, frequency: 'fortnightly' };
  if (/recycl/i.test(label)) return { bin_type: 'recycling', colour, frequency: 'fortnightly' };
  if (/refuse|general|rubbish/i.test(label)) return { bin_type: 'general', colour, frequency: 'fortnightly' };
  return { bin_type: 'other', colour, frequency: 'unknown' };
}

/** Collections from the all-dates page. Throws if the page has no date list. */
export function parseBlabySchedule(html: string, now: Date = new Date()): BinCollection[] {
  if (/No domestic refuse or recycling collection information/i.test(html)) return [];
  if (!/class="monthlycaldates"/i.test(html)) {
    throw new Error(`${TAG}: collection page had no date list`);
  }
  const today = londonToday(now);
  const out: BinCollection[] = [];
  const blocks = html.split(/<h3[^>]*class="collectiondate"[^>]*>/i).slice(1);
  let previous: string | null = null;
  for (const block of blocks) {
    const end = block.indexOf('</h3>');
    if (end < 0) continue;
    const raw = decodeHtmlText(block.slice(0, end)).replace(/:$/, '');
    const parsed = parseUkDate(raw, now);
    if (!parsed) continue;
    // Dates run in order; once inferred, keep the year rolling forward.
    let date: string = parsed;
    if (previous) {
      const year: number = Number(previous.slice(0, 4));
      const sameYear = `${year}${parsed.slice(4)}`;
      date = sameYear >= previous ? sameYear : `${year + 1}${parsed.slice(4)}`;
    }
    previous = date;
    if (date < today) continue;
    const body = block.slice(end);
    for (const a of body.matchAll(/<a\b[^>]*class="bintype"[^>]*>([\s\S]*?)<\/a>/gi)) {
      const alt = /alt="([^"]*)"/i.exec(a[1])?.[1] ?? '';
      const label = decodeHtmlText(a[1]);
      out.push({ ...streamFor(label, alt), date, notes: label || undefined });
    }
  }
  return dedupeCollections(out).sort((a, b) => a.date.localeCompare(b.date));
}

export const blabyAdapter: BinAdapter = {
  async lookupAddresses(rawPostcode: string): Promise<BinAddress[]> {
    const postcode = normalisePostcode(rawPostcode);
    const url = `${ORIGIN}/collections?${new URLSearchParams({ location: 'change', address: postcode })}`;
    const res = await safeFetch(url, { tag: TAG });
    const body = res ? await res.text() : null;
    assertNotBlocked(res, body, TAG);
    if (!res!.ok) throw new Error(`${TAG}: address lookup failed (HTTP ${res!.status})`);
    return parseBlabyAddresses(body ?? '', postcode);
  },

  async getCollections(address: BinAddress): Promise<BinCollection[]> {
    if (!/^\d+$/.test(address.uprn)) throw new Error(`${TAG}: property reference is not numeric`);
    const params = new URLSearchParams({ ref: address.uprn, redirect: 'collections' });
    const set = await safeFetch(`${ORIGIN}/set-location.php?${params}`, { tag: TAG, redirect: 'manual' });
    if (!set || set.status >= 400) {
      throw new Error(`${TAG}: could not select the property (HTTP ${set?.status ?? 'no answer'})`);
    }
    const cookies = (typeof set.headers.getSetCookie === 'function' ? set.headers.getSetCookie() : [])
      .map(c => c.split(';')[0].trim())
      .filter(c => /^PHPSESSID=/i.test(c));
    if (!cookies.length) throw new Error(`${TAG}: no session after selecting the property`);
    const res = await safeFetch(`${ORIGIN}/collections-all-dates`, {
      tag: TAG,
      headers: { Cookie: cookies.join('; ') },
    });
    if (!res || !res.ok) throw new Error(`${TAG}: collection lookup failed (HTTP ${res?.status ?? 'no answer'})`);
    return parseBlabySchedule(await res.text());
  },
};
