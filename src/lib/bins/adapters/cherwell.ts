/**
 * Cherwell District Council bin day adapter.
 * GSS: E07000177
 *
 * The bin search widget on Cherwell's Jadu site (forms.cherwell.gov.uk) is a
 * two-step flow, no browser needed:
 *
 *   1. POST /site/custom_scripts/bartec_postcode_lookup.php  (postcode=...)
 *      → [{ uprn, label }]; an unknown postcode answers [{ uprn: null, label: "" }]
 *   2. GET  /myaccount?uprn={uprn}
 *      → HTML with a "bin-collection-results" block: one list item per bin
 *        ("Green Bin", "Blue Bin", "Brown Bin", ...) holding the next
 *        collection date without a year ("18th December").
 *
 * Only the next date per bin is published. In Cherwell the green bin is
 * general waste, blue is recycling and brown is garden waste.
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
import { londonToday, stripTags } from './_devon-address-finder';

const GSS_CODE = 'E07000177';
const BASE = 'https://forms.cherwell.gov.uk';
const LOOKUP_URL = `${BASE}/site/custom_scripts/bartec_postcode_lookup.php`;
const RESULTS_URL = `${BASE}/myaccount`;
const TAG = 'cherwell';

export interface CherwellAddressRow {
  uprn?: string | number | null;
  label?: string | null;
}

export function cherwellRowsToAddresses(rows: CherwellAddressRow[], postcode: string): BinAddress[] {
  const out: BinAddress[] = [];
  const seen = new Set<string>();
  for (const r of rows) {
    const uprn = r.uprn === null || r.uprn === undefined ? '' : String(r.uprn).trim();
    if (!/^\d+$/.test(uprn) || seen.has(uprn)) continue;
    seen.add(uprn);
    out.push({ uprn, display: (r.label ?? '').replace(/\s+/g, ' ').trim(), postcode });
  }
  return out;
}

export function classifyCherwell(heading: string): Pick<BinCollection, 'bin_type' | 'colour'> {
  const h = heading.toLowerCase();
  if (/food/.test(h)) return { bin_type: 'food', colour: 'unknown' };
  if (/garden/.test(h)) return { bin_type: 'garden', colour: 'brown' };
  if (/glass/.test(h)) return { bin_type: 'glass', colour: 'unknown' };
  if (/recycl/.test(h)) return { bin_type: 'recycling', colour: 'blue' };
  if (/green/.test(h)) return { bin_type: 'general', colour: 'green' };
  if (/blue/.test(h)) return { bin_type: 'recycling', colour: 'blue' };
  if (/brown/.test(h)) return { bin_type: 'garden', colour: 'brown' };
  if (/refuse|rubbish|general|residual/.test(h)) return { bin_type: 'general', colour: 'unknown' };
  return { bin_type: 'other', colour: 'unknown' };
}

/** Parse the bin-collection-results block of the /myaccount page. */
export function parseCherwellResults(html: string, now: Date = new Date()): BinCollection[] {
  const today = londonToday(now);
  const out: BinCollection[] = [];
  for (const m of html.matchAll(/<li\b[^>]*>([\s\S]*?)<\/li>/gi)) {
    const inner = m[1];
    const head = /class="bin-collection-tasks__heading"[^>]*>([\s\S]*?)<\/h3>/i.exec(inner);
    const dateText = /class="bin-collection-tasks__date"[^>]*>([\s\S]*?)<\/p>/i.exec(inner);
    if (!head || !dateText) continue;
    const label = stripTags(head[1].replace(/<span class="visually-hidden">[\s\S]*?<\/span>/gi, ' '));
    const date = parseUkDate(stripTags(dateText[1]), now);
    if (!date || date < today) continue;
    out.push({ ...classifyCherwell(label), date, frequency: 'unknown', notes: label });
  }
  return dedupeCollections(out).sort((a, b) => a.date.localeCompare(b.date));
}

export const cherwellAdapter: BinAdapter = {
  async lookupAddresses(rawPostcode: string): Promise<BinAddress[]> {
    const postcode = normalisePostcode(rawPostcode);
    const res = await safeFetch(LOOKUP_URL, {
      tag: TAG,
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8',
        Accept: 'application/json',
        'X-Requested-With': 'XMLHttpRequest',
      },
      body: new URLSearchParams({ postcode }).toString(),
    });
    const body = res ? await res.text() : null;
    assertNotBlocked(res, body, 'Cherwell');
    if (!res!.ok) throw new Error(`Cherwell address lookup HTTP ${res!.status} (${redactUrl(LOOKUP_URL)})`);
    let rows: unknown;
    try {
      rows = JSON.parse(body ?? '');
    } catch {
      throw new Error('Cherwell address lookup returned non-JSON');
    }
    if (!Array.isArray(rows)) throw new Error('Cherwell address lookup: unexpected response');
    return cherwellRowsToAddresses(rows as CherwellAddressRow[], postcode);
  },

  async getCollections(address: BinAddress): Promise<BinCollection[]> {
    const url = `${RESULTS_URL}?uprn=${encodeURIComponent(address.uprn)}`;
    const res = await safeFetch(url, { tag: TAG });
    if (!res || !res.ok) {
      throw new Error(`Cherwell results HTTP ${res?.status ?? 'no response'} (${redactUrl(url)})`);
    }
    const html = await res.text();
    if (/no collection information for this property/i.test(html)) return [];
    if (!/bin-collection-results/.test(html)) {
      throw new Error('Cherwell results: no collection block on page');
    }
    return parseCherwellResults(html);
  },
};

export { GSS_CODE as CHERWELL_GSS_CODE };
