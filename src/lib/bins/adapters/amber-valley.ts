/**
 * Amber Valley Borough Council bin day adapter.
 * GSS: E07000032
 *
 * The council's "bin collection dates" page is a small jQuery app that calls
 * ASMX web services on info.ambervalley.gov.uk, which answer JSON:
 *
 *   lookupAddresses
 *     POST /WebServices/AVBCFeeds/GazetteerJSON.asmx/PropertyLookupFeed
 *          srchText=<postcode>
 *       → [{ uprn, addressComma, postcode, ... }]; street matches come back
 *         with a null uprn and are skipped; [] when nothing matches.
 *
 *   getCollections
 *     GET /WebServices/AVBCFeeds/WasteCollectionJSON.asmx/GetCollectionDetailsByUPRN?uprn=<uprn>
 *       → one object with the next date per stream (refuseNextDate,
 *         recyclingNextDate, greenNextDate, NextFoodDate and communal dates).
 *         "0001-01-01" / "1900-01-01" mean "no service".
 *
 * Only the next date per stream is published.
 */

import type { BinAdapter } from './base';
import type { BinAddress, BinCollection } from '../types';
import {
  assertNotBlocked,
  dedupeCollections,
  normalisePostcode,
  redactUrl,
  safeFetch,
} from '../parsing';
import { londonToday } from './_localgov-strict';

export const AMBER_VALLEY_GSS_CODE = 'E07000032';
const BASE = 'https://info.ambervalley.gov.uk/WebServices/AVBCFeeds';
const LOOKUP_URL = `${BASE}/GazetteerJSON.asmx/PropertyLookupFeed`;
const DETAILS_URL = `${BASE}/WasteCollectionJSON.asmx/GetCollectionDetailsByUPRN`;
const TAG = 'amber-valley';
const NAME = 'Amber Valley';

// ── Parsing (exported for tests) ──────────────────────────────────────────────

interface AmberValleyProperty {
  uprn?: string | number | null;
  addressComma?: string;
  postcode?: string;
}

function compact(pc: string): string {
  return pc.replace(/\s+/g, '').toUpperCase();
}

export function parseAmberValleyAddresses(body: unknown, postcode: string): BinAddress[] {
  if (!Array.isArray(body)) throw new Error('Amber Valley: unexpected address lookup response');
  const out: BinAddress[] = [];
  const seen = new Set<string>();
  for (const row of body as AmberValleyProperty[]) {
    if (!row || row.uprn === null || row.uprn === undefined) continue;
    const uprn = String(row.uprn).trim();
    if (!/^\d+$/.test(uprn) || seen.has(uprn)) continue;
    // The search is free text; keep only properties in the requested postcode.
    if (row.postcode && compact(row.postcode) !== compact(postcode)) continue;
    const display = (row.addressComma ?? '').replace(/\s+/g, ' ').trim();
    if (!display) continue;
    seen.add(uprn);
    out.push({ uprn, display, postcode: row.postcode?.trim() || postcode });
  }
  return out;
}

interface Stream {
  field: string;
  bin_type: BinCollection['bin_type'];
  colour: string;
  notes: string;
  /** Use the property's weekly/fortnightly flag. */
  usesWeeklyFlag?: boolean;
  frequency?: BinCollection['frequency'];
  /** Only counted when this boolean field is true. */
  when?: string;
}

const STREAMS: Stream[] = [
  { field: 'refuseNextDate', bin_type: 'general', colour: 'black', notes: 'Refuse', usesWeeklyFlag: true },
  { field: 'recyclingNextDate', bin_type: 'recycling', colour: 'blue', notes: 'Recycling', usesWeeklyFlag: true },
  { field: 'greenNextDate', bin_type: 'garden', colour: 'green', notes: 'Garden waste', frequency: 'fortnightly' },
  { field: 'NextFoodDate', bin_type: 'food', colour: 'unknown', notes: 'Food waste', frequency: 'weekly' },
  { field: 'communalRefNextDate', bin_type: 'general', colour: 'black', notes: 'Communal refuse', when: 'communalRefuse' },
  { field: 'communalRycNextDate', bin_type: 'recycling', colour: 'blue', notes: 'Communal recycling', when: 'communalRecycle' },
];

function isoDate(v: unknown): string | null {
  if (typeof v !== 'string') return null;
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(v);
  if (!m || Number(m[1]) < 2000) return null;
  return `${m[1]}-${m[2]}-${m[3]}`;
}

export function parseAmberValleyCollections(body: unknown, now: Date = new Date()): BinCollection[] {
  if (!body || typeof body !== 'object' || Array.isArray(body) || !('refuseNextDate' in body)) {
    throw new Error('Amber Valley: unexpected collection details response');
  }
  const d = body as Record<string, unknown>;
  const today = londonToday(now);
  const weekly = d.weeklyCollection === true;
  const out: BinCollection[] = [];
  for (const s of STREAMS) {
    if (s.when && d[s.when] !== true) continue;
    const date = isoDate(d[s.field]);
    if (!date || date < today) continue;
    out.push({
      bin_type: s.bin_type,
      date,
      colour: s.colour,
      frequency: s.usesWeeklyFlag ? (weekly ? 'weekly' : 'fortnightly') : (s.frequency ?? 'unknown'),
      notes: s.notes,
    });
  }
  return dedupeCollections(out).sort((a, b) => a.date.localeCompare(b.date));
}

// ── HTTP ──────────────────────────────────────────────────────────────────────

async function readJson(res: Response, body: string, what: string): Promise<unknown> {
  try {
    return JSON.parse(body);
  } catch {
    throw new Error(`Amber Valley: ${what} did not return JSON (HTTP ${res.status})`);
  }
}

export const amberValleyAdapter: BinAdapter = {
  async lookupAddresses(rawPostcode: string): Promise<BinAddress[]> {
    const pc = normalisePostcode(rawPostcode).replace(/\s+/g, '');
    // The search box expects the spaced form ("AB1 2CD").
    const postcode = pc.length > 3 ? `${pc.slice(0, -3)} ${pc.slice(-3)}` : pc;
    const res = await safeFetch(LOOKUP_URL, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8',
        Accept: 'application/json',
      },
      body: new URLSearchParams({ srchText: postcode }).toString(),
      tag: TAG,
    });
    const body = res ? await res.text() : null;
    assertNotBlocked(res, body, NAME);
    if (!res!.ok) throw new Error(`Amber Valley address lookup HTTP ${res!.status} (${redactUrl(LOOKUP_URL)})`);
    return parseAmberValleyAddresses(await readJson(res!, body ?? '', 'address lookup'), postcode);
  },

  async getCollections(address: BinAddress): Promise<BinCollection[]> {
    if (!/^\d+$/.test(address.uprn)) throw new Error('Amber Valley: invalid UPRN');
    const url = `${DETAILS_URL}?${new URLSearchParams({ uprn: address.uprn })}`;
    const res = await safeFetch(url, { headers: { Accept: 'application/json' }, tag: TAG });
    const body = res ? await res.text() : null;
    assertNotBlocked(res, body, NAME);
    if (!res!.ok) throw new Error(`Amber Valley collections HTTP ${res!.status} (${redactUrl(url)})`);
    return parseAmberValleyCollections(await readJson(res!, body ?? '', 'collection lookup'));
  },
};
