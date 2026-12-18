/**
 * Stroud District Council bin day adapter.
 * GSS: E07000082
 *
 * The council's "bin collection dates" page is a postcode search that feeds
 * its "My house" property page:
 *
 *   lookupAddresses
 *     GET https://www.stroud.gov.uk/webservice/getaddress?postcode=<PC>&page=<n>
 *       → { pages, addressList: [{ uprn, address, postcode, ... }] }
 *       `pages` is the number of further pages (0 = everything on page 0).
 *
 *   getCollections
 *     GET https://www.stroud.gov.uk/my-house?uprn=<uprn>&postcode=<PC>
 *       → HTML. The bins panel has
 *         <strong id="nextRubbishDateContainer">Wednesday 30 December 2026</strong>
 *         <strong id="nextRecyclingDateContainer">…</strong>
 *         and a #gardenWasteDay block that holds a date only for subscribers.
 *       Food waste goes on the same days as rubbish and recycling (weekly),
 *       so it is listed on both of those dates.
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

export const STROUD_GSS_CODE = 'E07000082';
const ORIGIN = 'https://www.stroud.gov.uk';
const NAME = 'Stroud';
const MAX_PAGES = 20;

interface StroudAddressRow {
  uprn?: string | number | null;
  address?: string | null;
  postcode?: string | null;
}

interface StroudAddressPage {
  pages?: number | string;
  addressList?: StroudAddressRow[];
}

// ── Parsing (exported for tests) ──────────────────────────────────────────────

export function parseStroudAddressPage(json: unknown, postcode: string): { addresses: BinAddress[]; pages: number } {
  const page = json as StroudAddressPage | null;
  if (!page || !Array.isArray(page.addressList)) throw new Error(`${NAME}: unexpected address lookup response`);
  const addresses: BinAddress[] = [];
  for (const r of page.addressList) {
    const uprn = String(r.uprn ?? '').trim();
    const display = String(r.address ?? '').replace(/\s+/g, ' ').trim();
    if (!/^\d+$/.test(uprn) || !display) continue;
    addresses.push({ uprn, display, postcode: (r.postcode ?? '').trim() || postcode });
  }
  const pages = Number(page.pages ?? 0);
  return { addresses, pages: Number.isFinite(pages) && pages > 0 ? Math.floor(pages) : 0 };
}

const DATE_RE = /\b(?:Mon|Tues|Wednes|Thurs|Fri|Satur|Sun)day,? \d{1,2}(?:st|nd|rd|th)? [A-Z][a-z]+ \d{4}\b/;

function innerText(html: string, id: string): string | null {
  const re = new RegExp(`<([a-z0-9]+)\\b[^>]*\\bid="${id}"[^>]*>([\\s\\S]*?)</\\1>`, 'i');
  const m = re.exec(html);
  return m ? decodeHtmlText(m[2]) : null;
}

function dateIn(text: string | null): string | null {
  if (!text) return null;
  const m = DATE_RE.exec(text);
  return m ? parseUkDate(m[0]) : null;
}

export function parseStroudCollections(html: string, now: Date = new Date()): BinCollection[] {
  const rubbishText = innerText(html, 'nextRubbishDateContainer');
  const recyclingText = innerText(html, 'nextRecyclingDateContainer');
  if (rubbishText === null && recyclingText === null) {
    throw new Error(`${NAME}: unexpected property page (no bins panel)`);
  }
  const today = londonToday(now);
  const rubbish = dateIn(rubbishText);
  const recycling = dateIn(recyclingText);
  const garden = dateIn(innerText(html, 'gardenWasteDay'));

  const out: BinCollection[] = [];
  const add = (bin_type: BinCollection['bin_type'], date: string | null, colour: string, notes: string) => {
    if (date && date >= today) out.push({ bin_type, date, colour, frequency: 'unknown', notes });
  };
  add('general', rubbish, 'black', 'Rubbish');
  add('recycling', recycling, 'unknown', 'Recycling');
  if (/same days as (?:refuse|rubbish) (?:\x26amp;|\x26|and) recycling collections/i.test(html)) {
    add('food', rubbish, 'unknown', 'Food waste');
    add('food', recycling, 'unknown', 'Food waste');
  }
  add('garden', garden, 'green', 'Garden waste');
  return dedupeCollections(out).sort((a, b) => a.date.localeCompare(b.date));
}

// ── HTTP ─────────────────────────────────────────────────────────────────────

async function fetchText(url: string, what: string, accept: string): Promise<string> {
  const res = await safeFetch(url, { headers: { Accept: accept }, tag: NAME });
  const body = res ? await res.text() : null;
  assertNotBlocked(res, body, NAME);
  if (!res!.ok) throw new Error(`${NAME}: ${what} HTTP ${res!.status} (${redactUrl(url)})`);
  return body ?? '';
}

export const stroudAdapter: BinAdapter = {
  async lookupAddresses(rawPostcode: string): Promise<BinAddress[]> {
    const postcode = normalisePostcode(rawPostcode);
    const out: BinAddress[] = [];
    const seen = new Set<string>();
    let lastPage = 0;
    for (let page = 0; page <= lastPage && page < MAX_PAGES; page++) {
      const params = new URLSearchParams({ postcode, page: String(page) });
      const body = await fetchText(`${ORIGIN}/webservice/getaddress?${params}`, 'address lookup', 'application/json');
      let json: unknown;
      try {
        json = JSON.parse(body);
      } catch {
        throw new Error(`${NAME}: address lookup returned an unexpected response`);
      }
      const { addresses, pages } = parseStroudAddressPage(json, postcode);
      if (page === 0) lastPage = pages;
      for (const a of addresses) {
        if (seen.has(a.uprn)) continue;
        seen.add(a.uprn);
        out.push(a);
      }
      if (!addresses.length) break;
    }
    return out;
  },

  async getCollections(address: BinAddress): Promise<BinCollection[]> {
    const uprn = String(address.uprn).trim();
    if (!/^\d+$/.test(uprn)) throw new Error(`${NAME}: invalid UPRN`);
    const params = new URLSearchParams({ uprn, postcode: normalisePostcode(address.postcode) });
    const html = await fetchText(`${ORIGIN}/my-house?${params}`, 'property page', 'text/html');
    return parseStroudCollections(html);
  },
};
