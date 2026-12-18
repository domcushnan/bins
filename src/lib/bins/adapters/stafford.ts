/**
 * Stafford Borough Council bin day adapter.
 * GSS: E07000197
 *
 * The council's "About My Area" lookup is a Drupal view on www.staffordbc.gov.uk
 * (the customers.* portal it is also linked from sits behind a bot challenge,
 * but the www site answers plain requests):
 *
 *   lookupAddresses
 *     GET /bins?field_add_data_postcode_value=<POSTCODE, no space>[&page=N]
 *       → `.views-row` links `/address/<uprn>` with the address as link text,
 *         paged (a `pager__item--next` link while more pages remain);
 *         "No record found." when the postcode is unknown.
 *
 *   getCollections
 *     GET /address/<uprn>
 *       → a "My Area" table with rows such as
 *         "Next refuse (green bin) collection date" | "Sat 19 Dec 2026".
 *
 * Only the next date per stream is published per property.
 */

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
import { decodeHtmlText, londonToday } from './_localgov-strict';

export const STAFFORD_GSS_CODE = 'E07000197';
const BASE = 'https://www.staffordbc.gov.uk';
const TAG = 'stafford';
const NAME = 'Stafford';
const MAX_PAGES = 10;

// ── Parsing (exported for tests) ──────────────────────────────────────────────

export interface StaffordSearchPage {
  addresses: BinAddress[];
  hasNext: boolean;
}

export function parseStaffordSearch(html: string, postcode: string): StaffordSearchPage {
  const addresses: BinAddress[] = [];
  const re = /<a\b[^>]*href="\/address\/(\d+)"[^>]*>([\s\S]*?)<\/a>/gi;
  for (let m = re.exec(html); m; m = re.exec(html)) {
    const display = decodeHtmlText(m[2]);
    if (display) addresses.push({ uprn: m[1], display, postcode });
  }
  if (addresses.length === 0 && !/No record found/i.test(html) && !/views-exposed-form-about-my-area/i.test(html)) {
    throw new Error('Stafford: unexpected address search page');
  }
  return { addresses, hasNext: /pager__item--next/i.test(html) };
}

function binType(label: string): BinCollection['bin_type'] {
  if (/food/i.test(label)) return 'food';
  if (/garden|brown/i.test(label)) return 'garden';
  if (/glass/i.test(label)) return 'glass';
  if (/recycl/i.test(label)) return 'recycling';
  if (/refuse|rubbish|general|residual/i.test(label)) return 'general';
  return 'other';
}

function colour(label: string, type: BinCollection['bin_type']): string {
  const m = /\((\w+)\s+bin/i.exec(label);
  if (m) return m[1].toLowerCase();
  switch (type) {
    case 'general': return 'green';
    case 'recycling': return 'blue';
    case 'garden': return 'brown';
    default: return 'unknown';
  }
}

export function parseStaffordCollections(html: string, now: Date = new Date()): BinCollection[] {
  if (!/<h2>\s*My Area\s*<\/h2>/i.test(html) && !/class="table my-area/i.test(html)) {
    throw new Error('Stafford: unexpected property page');
  }
  const today = londonToday(now);
  const out: BinCollection[] = [];
  for (const row of html.matchAll(/<tr\b[^>]*>([\s\S]*?)<\/tr>/gi)) {
    const cells = [...row[1].matchAll(/<td\b[^>]*>([\s\S]*?)<\/td>/gi)].map(c => decodeHtmlText(c[1]));
    if (cells.length < 2) continue;
    const m = /^Next\s+(.+?)\s+collection date$/i.exec(cells[0]);
    if (!m) continue;
    const date = parseUkDate(cells[1].replace(/\s+/g, ' '));
    if (!date || date < today) continue;
    const label = m[1];
    const type = binType(label);
    out.push({
      bin_type: type,
      date,
      colour: colour(label, type),
      frequency: 'fortnightly',
      notes: label.charAt(0).toUpperCase() + label.slice(1),
    });
  }
  return dedupeCollections(out).sort((a, b) => a.date.localeCompare(b.date));
}

// ── HTTP ──────────────────────────────────────────────────────────────────────

async function getPage(url: string): Promise<string> {
  const res = await safeFetch(url, { tag: TAG });
  const body = res ? await res.text() : null;
  assertNotBlocked(res, body, NAME);
  if (!res!.ok) throw new Error(`Stafford site HTTP ${res!.status} (${redactUrl(url)})`);
  return body ?? '';
}

export const staffordAdapter: BinAdapter = {
  async lookupAddresses(rawPostcode: string): Promise<BinAddress[]> {
    const postcode = normalisePostcode(rawPostcode);
    const compact = postcode.replace(/\s+/g, '');
    const out: BinAddress[] = [];
    const seen = new Set<string>();
    for (let page = 0; page < MAX_PAGES; page++) {
      const qs = new URLSearchParams({ field_add_data_postcode_value: compact });
      if (page > 0) qs.set('page', String(page));
      const result = parseStaffordSearch(await getPage(`${BASE}/bins?${qs}`), postcode);
      for (const a of result.addresses) {
        if (seen.has(a.uprn)) continue;
        seen.add(a.uprn);
        out.push(a);
      }
      if (!result.hasNext) break;
    }
    return out;
  },

  async getCollections(address: BinAddress): Promise<BinCollection[]> {
    if (!/^\d+$/.test(address.uprn)) throw new Error('Stafford: invalid UPRN');
    return parseStaffordCollections(await getPage(`${BASE}/address/${address.uprn}`));
  },
};
