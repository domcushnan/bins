/**
 * Runnymede Borough Council bin day adapter.
 * GSS: E07000212
 *
 * Runnymede's "Check your bin collection day" page is a Jadu CMS widget that
 * works with plain GET requests, no session needed:
 *
 *   1. GET {PAGE}?postcode=<postcode>
 *        → <select name="address"> whose options are UPRN → address
 *   2. GET {PAGE}?address=<uprn>
 *        → a table of "Service" / "Next collection date" rows
 *          ("Tuesday, 22 December 2026")
 *
 * Only reads; nothing is submitted.
 */

import type { BinAdapter } from './base';
import type { BinAddress, BinCollection } from '../types';
import {
  assertNotBlocked,
  dedupeCollections,
  inferBinType,
  inferColour,
  normalisePostcode,
  parseUkDate,
  safeFetch,
} from '../parsing';
import { londonToday } from './_localgov-strict';

const GSS_CODE = 'E07000212';
const PAGE = 'https://www.runnymede.gov.uk/homepage/150/check-your-bin-collection-day';
const TAG = 'Runnymede';

function decode(s: string): string {
  return s
    .replace(/<[^>]+>/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&#0?39;|&apos;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&nbsp;/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Read the address options from the postcode results page. A page without the
 * widget throws; the widget without an address select means no addresses.
 */
export function parseRunnymedeAddresses(html: string, postcode: string): BinAddress[] {
  if (!html.includes('widget-bin-collection')) throw new Error(`${TAG}: unexpected address page`);
  const select = /<select\b[^>]*\bname="address"[^>]*>([\s\S]*?)<\/select>/i.exec(html);
  if (!select) return [];
  const out: BinAddress[] = [];
  const seen = new Set<string>();
  for (const m of select[1].matchAll(/<option\b[^>]*\bvalue="(\d+)"[^>]*>([\s\S]*?)<\/option>/gi)) {
    const uprn = m[1];
    const display = decode(m[2]);
    if (!display || seen.has(uprn)) continue;
    seen.add(uprn);
    out.push({ uprn, display, postcode });
  }
  return out;
}

/** Read the "Service / Next collection date" table, keeping today and later. */
export function parseRunnymedeCollections(html: string, now: Date = new Date()): BinCollection[] {
  if (!html.includes('widget-bin-collection')) throw new Error(`${TAG}: unexpected schedule page`);
  const table = /<table\b[^>]*>([\s\S]*?)<\/table>/i.exec(
    html.slice(html.indexOf('widget-bin-collection')),
  );
  if (!table) return [];
  const today = londonToday(now);
  const out: BinCollection[] = [];
  for (const row of table[1].matchAll(/<tr\b[^>]*>([\s\S]*?)<\/tr>/gi)) {
    const cells = [...row[1].matchAll(/<td\b[^>]*>([\s\S]*?)<\/td>/gi)].map(c => decode(c[1]));
    if (cells.length < 2) continue;
    const [service, when] = cells;
    const date = parseUkDate(when, now);
    if (!service || !date || date < today) continue;
    const bin_type = /caddy/i.test(service) ? 'food' : inferBinType(service);
    out.push({ bin_type, date, colour: inferColour(service), frequency: 'unknown', dateSource: 'council', notes: service });
  }
  return dedupeCollections(out).sort((a, b) => a.date.localeCompare(b.date));
}

async function getPage(query: Record<string, string>): Promise<string> {
  const url = `${PAGE}?${new URLSearchParams(query)}`;
  const res = await safeFetch(url, { tag: TAG });
  const text = res ? await res.text() : null;
  assertNotBlocked(res, text, TAG);
  if (!res!.ok) throw new Error(`${TAG}: HTTP ${res!.status}`);
  return text ?? '';
}

export const runnymedeAdapter: BinAdapter = {
  async lookupAddresses(rawPostcode: string): Promise<BinAddress[]> {
    const postcode = normalisePostcode(rawPostcode);
    return parseRunnymedeAddresses(await getPage({ postcode }), postcode);
  },

  async getCollections(address: BinAddress): Promise<BinCollection[]> {
    const uprn = String(address.uprn).trim();
    if (!/^\d+$/.test(uprn)) throw new Error(`${TAG}: invalid UPRN`);
    return parseRunnymedeCollections(await getPage({ address: uprn }));
  },
};

export { GSS_CODE as RUNNYMEDE_GSS_CODE };
