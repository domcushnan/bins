/**
 * East Staffordshire Borough Council bin day adapter.
 * GSS: E07000193
 *
 * The council's "collection dates" lookup is a Drupal view on
 * www.eaststaffsbc.gov.uk, served as plain GET pages:
 *
 *   lookupAddresses
 *     GET /bins-rubbish-recycling/collection-dates?postal_code=<POSTCODE>[&page=N]
 *       → `.views-row` links `/bins-rubbish-recycling/collection-dates/<id>`
 *         with the address as link text, 20 per page with a
 *         `pager__item--next` link while more remain; no rows when the
 *         postcode has no properties.
 *
 *   getCollections
 *     GET /bins-rubbish-recycling/collection-dates/<id>
 *       → `.bin_collections`: "Your next collection: Tuesday, 22nd December"
 *         and "Other collections" entries, each followed by
 *         `<ul class="containers">` naming the bins ("Grey Bin", "Blue Bag",
 *         "Weekly Food Waste", ...). Dates carry no year.
 */

import type { BinAdapter } from './base';
import type { BinAddress, BinCollection } from '../types';
import {
  assertNotBlocked,
  inferBinTypeWith,
  normalisePostcode,
  parseUkDate,
  redactUrl,
  safeFetch,
} from '../parsing';
import { decodeHtmlText, londonToday } from './_localgov-strict';

export const EAST_STAFFORDSHIRE_GSS_CODE = 'E07000193';
const BASE = 'https://www.eaststaffsbc.gov.uk';
const SEARCH_PATH = '/bins-rubbish-recycling/collection-dates';
const TAG = 'east-staffordshire';
const NAME = 'East Staffordshire';
const MAX_PAGES = 10;

// ── Parsing (exported for tests) ──────────────────────────────────────────────

export interface EastStaffsSearchPage {
  addresses: BinAddress[];
  hasNext: boolean;
}

export function parseEastStaffsSearch(html: string, postcode: string): EastStaffsSearchPage {
  if (!/views-exposed-form-waste-collection-lookup/i.test(html)) {
    throw new Error('East Staffordshire: unexpected address search page');
  }
  const addresses: BinAddress[] = [];
  const re = /<a\b[^>]*href="\/bins-rubbish-recycling\/collection-dates\/(\d+)"[^>]*>([\s\S]*?)<\/a>/gi;
  for (let m = re.exec(html); m; m = re.exec(html)) {
    const display = decodeHtmlText(m[2]);
    if (display) addresses.push({ uprn: m[1], display, postcode });
  }
  return { addresses, hasNext: /pager__item--next/i.test(html) };
}

const TYPE_OVERRIDES: ReadonlyArray<readonly [RegExp, BinCollection['bin_type']]> = [
  [/food/i, 'food'],
  [/brown|garden/i, 'garden'],
  [/blue/i, 'recycling'],
  [/grey|black/i, 'general'],
];

function colour(name: string): string {
  const m = /\b(grey|blue|brown|green|black|purple|red)\b/i.exec(name);
  return m ? m[1].toLowerCase() : 'unknown';
}

function frequency(type: BinCollection['bin_type'], name: string): BinCollection['frequency'] {
  if (/weekly/i.test(name) || type === 'food') return 'weekly';
  if (type === 'general' || type === 'recycling' || type === 'garden') return 'fortnightly';
  return 'unknown';
}

export function parseEastStaffsCollections(html: string, now: Date = new Date()): BinCollection[] {
  const start = html.indexOf('class="bin_collections"');
  if (start < 0) throw new Error('East Staffordshire: unexpected property page');
  const section = html.slice(start);
  const today = londonToday(now);

  // One entry per (date, stream); a bin and a bag in the same stream share it.
  const byKey = new Map<string, BinCollection>();
  const re =
    /([A-Z][a-z]+day,?\s+\d{1,2}(?:st|nd|rd|th)?\s+[A-Z][a-z]+(?:\s+\d{4})?)\s*(?:<\/h2>)?\s*<ul\b[^>]*class="containers"[^>]*>([\s\S]*?)<\/ul>/g;
  for (const m of section.matchAll(re)) {
    const date = parseUkDate(m[1].replace(/\s+/g, ' '), now);
    if (!date || date < today) continue;
    for (const item of m[2].matchAll(/<div\b[^>]*field__item[^>]*>([\s\S]*?)<\/div>/gi)) {
      const name = decodeHtmlText(item[1]);
      if (!name) continue;
      const type = inferBinTypeWith(TYPE_OVERRIDES, name);
      const key = `${date}:${type}`;
      const existing = byKey.get(key);
      if (existing) {
        if (!existing.notes?.includes(name)) existing.notes = `${existing.notes}, ${name}`;
        continue;
      }
      byKey.set(key, { bin_type: type, date, colour: colour(name), frequency: frequency(type, name), notes: name });
    }
  }
  return [...byKey.values()].sort((a, b) => a.date.localeCompare(b.date));
}

// ── HTTP ──────────────────────────────────────────────────────────────────────

async function getPage(url: string): Promise<string> {
  const res = await safeFetch(url, { tag: TAG });
  const body = res ? await res.text() : null;
  assertNotBlocked(res, body, NAME);
  if (!res!.ok) throw new Error(`East Staffordshire site HTTP ${res!.status} (${redactUrl(url)})`);
  return body ?? '';
}

export const eastStaffordshireAdapter: BinAdapter = {
  async lookupAddresses(rawPostcode: string): Promise<BinAddress[]> {
    const pc = normalisePostcode(rawPostcode).replace(/\s+/g, '');
    // The council search expects the spaced form ("AB1 2CD").
    const postcode = pc.length > 3 ? `${pc.slice(0, -3)} ${pc.slice(-3)}` : pc;
    const out: BinAddress[] = [];
    const seen = new Set<string>();
    for (let page = 0; page < MAX_PAGES; page++) {
      const qs = new URLSearchParams({ postal_code: postcode });
      if (page > 0) qs.set('page', String(page));
      const result = parseEastStaffsSearch(await getPage(`${BASE}${SEARCH_PATH}?${qs}`), postcode);
      for (const a of result.addresses) {
        if (seen.has(a.uprn)) continue;
        seen.add(a.uprn);
        out.push(a);
      }
      if (!result.hasNext || result.addresses.length === 0) break;
    }
    return out;
  },

  async getCollections(address: BinAddress): Promise<BinCollection[]> {
    if (!/^\d+$/.test(address.uprn)) throw new Error('East Staffordshire: invalid property id');
    return parseEastStaffsCollections(await getPage(`${BASE}${SEARCH_PATH}/${address.uprn}`));
  },
};
