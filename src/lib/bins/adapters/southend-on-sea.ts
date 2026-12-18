/**
 * Southend-on-Sea City Council bin day adapter.
 * GSS: E06000033
 *
 * The council's "Collection days" page embeds the Cloud9 Technologies
 * waste-collections widget (client id "southend"). The widget calls two
 * read-only JSON endpoints on apps.cloud9technologies.com:
 *
 *   1. GET /southend/citizenmobile/webapi/addresses?postcode=…
 *        → { addresses: [{ uprn, fullAddress, postcode, … }] }
 *   2. GET /southend/citizenmobile/webapi/wastecollections/{uprn}
 *        → { wasteCollectionDates: { uprn, cacheKey,
 *              containerNCollectionDetails: { containerDescription,
 *                collectionDate: "YYYY-MM-DDT00:00:00", dateChanged,
 *                dateChangeReason } | null } }
 *
 * Each container carries the council's next published date for that bin.
 * Nothing is submitted.
 */

import type { BinAdapter } from './base';
import type { BinAddress, BinCollection } from '../types';
import {
  assertNotBlocked,
  inferBinType,
  normalisePostcode,
  safeFetch,
} from '../parsing';
import { londonToday } from './_localgov-strict';

import {southendPaused} from '../collection-time';

const GSS_CODE = 'E06000033';
const API = 'https://apps.cloud9technologies.com/southend/citizenmobile/webapi';
const TAG = 'Southend-on-Sea';

interface Cloud9Address {
  uprn?: unknown;
  fullAddress?: unknown;
  addressLine1?: unknown;
  addressLine2?: unknown;
  town?: unknown;
  postcode?: unknown;
}

interface Cloud9Container {
  containerDescription?: unknown;
  collectionDate?: unknown;
  dateChanged?: unknown;
  dateChangeReason?: unknown;
}

function str(v: unknown): string {
  return typeof v === 'string' ? v.replace(/\s+/g, ' ').trim() : typeof v === 'number' ? String(v) : '';
}

/** Colour only when the container's own name states one ("Pink Lid Recycling Bin"). */
function statedColour(name: string): string {
  const m = /\b(black|blue|brown|green|grey|gray|pink|purple|red|white|yellow|orange)\b/i.exec(name);
  if (!m) return 'unknown';
  const c = m[1].toLowerCase();
  return c === 'gray' ? 'grey' : c;
}

function parseJson(text: string, what: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    throw new Error(`${TAG}: ${what} response was not JSON`);
  }
}

// ── Parsing ──────────────────────────────────────────────────────────────────

export function parseSouthendAddresses(body: unknown, postcode: string): BinAddress[] {
  const list = (body as { addresses?: unknown } | null)?.addresses;
  if (!Array.isArray(list)) throw new Error(`${TAG}: unexpected address response`);
  const out: BinAddress[] = [];
  const seen = new Set<string>();
  for (const raw of list as Cloud9Address[]) {
    const uprn = str(raw?.uprn);
    if (!/^\d+$/.test(uprn) || seen.has(uprn)) continue;
    const display =
      str(raw.fullAddress) ||
      [raw.addressLine1, raw.addressLine2, raw.town].map(str).filter(Boolean).join(', ');
    if (!display) continue;
    seen.add(uprn);
    out.push({ uprn, display, postcode: str(raw.postcode) || postcode });
  }
  return out;
}

export function parseSouthendCollections(body: unknown, now: Date = new Date()): BinCollection[] {
  const dates = (body as { wasteCollectionDates?: unknown } | null)?.wasteCollectionDates;
  if (!dates || typeof dates !== 'object' || Array.isArray(dates)) {
    throw new Error(`${TAG}: unexpected collection response`);
  }
  const today = londonToday(now);
  const out: BinCollection[] = [];
  for (const [key, value] of Object.entries(dates as Record<string, unknown>)) {
    if (!/^container\d+CollectionDetails$/.test(key) || !value || typeof value !== 'object') continue;
    const c = value as Cloud9Container;
    const name = str(c.containerDescription);
    const date = str(c.collectionDate).slice(0, 10);
    if (!name || !/^\d{4}-\d{2}-\d{2}$/.test(date) || date < today) continue;
    const bin_type=inferBinType(name);
    if(southendPaused({date,bin_type})) continue;
    const reason = c.dateChanged === true ? str(c.dateChangeReason) : '';
    out.push({
      bin_type, dateSource:'council',
      date,
      colour: statedColour(name),
      frequency: 'unknown',
      notes: reason ? `${name} (${reason})` : name,
    });
  }
  // Two recycling containers can share a date, so dedupe on the container too.
  const seen = new Set<string>();
  return out
    .filter(c => {
      const key = `${c.date}|${c.notes}`;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    })
    .sort((a, b) => a.date.localeCompare(b.date));
}

// ── HTTP ─────────────────────────────────────────────────────────────────────

const HEADERS = { Accept: 'application/json', 'Content-Type': 'application/json' };

export const southendOnSeaAdapter: BinAdapter = {
  async lookupAddresses(rawPostcode: string): Promise<BinAddress[]> {
    const postcode = normalisePostcode(rawPostcode);
    const res = await safeFetch(`${API}/addresses?postcode=${encodeURIComponent(postcode)}`, {
      headers: HEADERS,
      tag: TAG,
    });
    const text = res ? await res.text() : null;
    assertNotBlocked(res, text, TAG);
    if (!res!.ok) throw new Error(`${TAG}: address lookup HTTP ${res!.status}`);
    return parseSouthendAddresses(parseJson(text ?? '', 'address'), postcode);
  },

  async getCollections(address: BinAddress): Promise<BinCollection[]> {
    const uprn = String(address.uprn).trim();
    if (!/^\d+$/.test(uprn)) throw new Error(`${TAG}: invalid UPRN`);
    const res = await safeFetch(`${API}/wastecollections/${encodeURIComponent(uprn)}`, {
      headers: HEADERS,
      tag: TAG,
    });
    const text = res ? await res.text() : null;
    assertNotBlocked(res, text, TAG);
    if (!res!.ok) throw new Error(`${TAG}: collection lookup HTTP ${res!.status}`);
    return parseSouthendCollections(parseJson(text ?? '', 'collection'), new Date());
  },
};

export { GSS_CODE as SOUTHEND_ON_SEA_GSS_CODE };
