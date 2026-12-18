/**
 * Wyre Council bin day adapter.
 * GSS: E07000128
 *
 * "Find out your bin collection day" (www.wyre.gov.uk/bincollections) is a
 * site widget. Its own page script asks a small JSON endpoint for the
 * addresses, then reloads the page with the chosen UPRN:
 *
 *   1. POST /singlepoint_ajax/<postcode>   (X-Requested-With: XMLHttpRequest,
 *      as the page's jQuery call sends)
 *        → [{ uprn, label }]; an unknown postcode answers 404
 *   2. GET  /bincollections?uprn=<uprn>
 *        → .bin-collection-results with one card per bin:
 *          h3.bin-collection-tasks__heading "Grey bin",
 *          p.bin-collection-tasks__date "24th December" (no year)
 *
 * A property with no service gets "We have no collection information for
 * this property" instead. Each bin shows its next date only. No session or cookies are needed.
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

export const WYRE_GSS_CODE = 'E07000128';

const ORIGIN = 'https://www.wyre.gov.uk';
const TAG = 'Wyre';

interface WyreAddressRow {
  uprn?: string | number;
  label?: string;
}

export function parseWyreAddresses(json: unknown, postcode: string): BinAddress[] {
  const rows: WyreAddressRow[] = Array.isArray(json)
    ? json
    : json && typeof json === 'object'
      ? (Object.values(json) as WyreAddressRow[])
      : [];
  const seen = new Set<string>();
  const out: BinAddress[] = [];
  for (const row of rows) {
    const uprn = String(row?.uprn ?? '').trim();
    const display = decodeHtmlText(String(row?.label ?? ''));
    if (!/^\d+$/.test(uprn) || !display || seen.has(uprn)) continue;
    seen.add(uprn);
    out.push({ uprn, display, postcode });
  }
  return out;
}

const STREAMS: ReadonlyArray<readonly [RegExp, BinCollection['bin_type'], string, BinCollection['frequency']]> = [
  [/food/i, 'food', 'unknown', 'weekly'],
  [/grey/i, 'general', 'grey', 'fortnightly'],
  [/blue/i, 'recycling', 'blue', 'fortnightly'],
  [/red/i, 'recycling', 'red', 'fortnightly'],
  [/green/i, 'garden', 'green', 'fortnightly'],
];

/** Read the result cards. Throws if the page shows no results block. */
export function parseWyreSchedule(html: string, now: Date = new Date()): BinCollection[] {
  if (/We have no collection information for this property/i.test(html)) return [];
  if (!html.includes('bin-collection-results')) {
    throw new Error(`${TAG}: collection page had no results`);
  }
  const today = londonToday(now);
  const out: BinCollection[] = [];
  const cards = html.split(/<li\b[^>]*class="[^"]*list__item[^"]*"[^>]*>/i).slice(1);
  for (const card of cards) {
    const heading = /bin-collection-tasks__heading[^>]*>([\s\S]*?)<\/h3>/i.exec(card);
    const rawDate = /bin-collection-tasks__date[^>]*>([\s\S]*?)<\/p>/i.exec(card);
    if (!heading || !rawDate) continue;
    // The heading wraps the bin name in visually-hidden "Your next … collection".
    const name = decodeHtmlText(heading[1].replace(/<span class="visually-hidden">[\s\S]*?<\/span>/gi, ''));
    const date = parseUkDate(decodeHtmlText(rawDate[1]), now);
    if (!date || date < today) continue;
    const stream = STREAMS.find(([re]) => re.test(name));
    out.push({
      bin_type: stream?.[1] ?? 'other',
      date,
      colour: stream?.[2] ?? 'unknown',
      frequency: stream?.[3] ?? 'unknown',
      notes: name,
    });
  }
  return dedupeCollections(out).sort((a, b) => a.date.localeCompare(b.date));
}

export const wyreAdapter: BinAdapter = {
  async lookupAddresses(rawPostcode: string): Promise<BinAddress[]> {
    const postcode = normalisePostcode(rawPostcode);
    const res = await safeFetch(`${ORIGIN}/singlepoint_ajax/${encodeURIComponent(postcode)}`, {
      method: 'POST',
      tag: TAG,
      headers: {
        Accept: 'application/json, text/javascript, */*; q=0.01',
        'X-Requested-With': 'XMLHttpRequest',
        Referer: `${ORIGIN}/bincollections`,
      },
    });
    const body = res ? await res.text() : null;
    assertNotBlocked(res, body, TAG);
    if (res!.status === 404) return [];
    if (!res!.ok) throw new Error(`${TAG}: address lookup failed (HTTP ${res!.status})`);
    let json: unknown;
    try {
      json = JSON.parse(body ?? '');
    } catch {
      throw new Error(`${TAG}: address lookup returned an unexpected page`);
    }
    return parseWyreAddresses(json, postcode);
  },

  async getCollections(address: BinAddress): Promise<BinCollection[]> {
    const url = `${ORIGIN}/bincollections?${new URLSearchParams({ uprn: address.uprn })}`;
    const res = await safeFetch(url, { tag: TAG });
    if (!res || !res.ok) throw new Error(`${TAG}: collection lookup failed (HTTP ${res?.status ?? 'no answer'})`);
    return parseWyreSchedule(await res.text());
  },
};
