/**
 * North Lincolnshire Council bin day adapter.
 * GSS: E06000013
 *
 * The council's "Bin and box collection dates" page (northlincs.gov.uk) loads
 * a script that talks to two JSON endpoints on the council's m.northlincs
 * host. No session or token is needed:
 *
 *   1. GET /findlocation/search.json?authority_code=2003&search_term={postcode}
 *        → { count, msg, Results: [{ uprn, display, postcode, … }] }
 *      (a free-text gazetteer search; we keep rows in the requested postcode)
 *   2. GET /bin_collections?no_collections=20&uprn={uprn}
 *        → { Collections: [{ CollectionDate: "YYYY-MM-DD", BinCodeDescription, … }] }
 *
 * The council's page hides textile bag collections, and so do we.
 */

import type { BinAdapter } from './base';
import type { BinAddress, BinCollection } from '../types';
import { normalisePostcode, safeFetch } from '../parsing';

const GSS_CODE = 'E06000013';
const BASE = 'https://m.northlincs.gov.uk';
const AUTHORITY_CODE = '2003';
const NO_COLLECTIONS = 20;
const TAG = 'north-lincolnshire';

export interface NorthLincsLocation {
  uprn?: string | number | null;
  display?: string | null;
  postcode?: string | null;
}

export interface NorthLincsCollection {
  CollectionDate?: string | null;
  BinCodeDescription?: string | null;
  RoundType?: string | null;
  ContainerDescription?: string | null;
}

function londonToday(now: Date): string {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Europe/London', year: 'numeric', month: '2-digit', day: '2-digit',
  }).formatToParts(now);
  const get = (t: string) => parts.find(p => p.type === t)?.value ?? '';
  return `${get('year')}-${get('month')}-${get('day')}`;
}

async function getJson<T>(url: string): Promise<T> {
  const res = await safeFetch(url, { tag: TAG, headers: { Accept: 'application/json' } });
  if (!res) throw new Error(`North Lincolnshire: request to ${new URL(url).host} failed`);
  if (!res.ok) throw new Error(`North Lincolnshire HTTP ${res.status}`);
  try {
    return (await res.json()) as T;
  } catch {
    throw new Error('North Lincolnshire: unexpected response (not JSON)');
  }
}

const compact = (pc: string) => pc.replace(/\s+/g, '').toUpperCase();

export function locationsToAddresses(rows: NorthLincsLocation[], postcode: string): BinAddress[] {
  const want = compact(postcode);
  const out: BinAddress[] = [];
  const seen = new Set<string>();
  for (const r of rows) {
    if (r.postcode && compact(r.postcode) !== want) continue;
    const uprn = r.uprn === undefined || r.uprn === null ? '' : String(r.uprn).trim();
    if (!/^\d+$/.test(uprn) || seen.has(uprn)) continue;
    seen.add(uprn);
    out.push({ uprn, display: (r.display ?? '').replace(/\s+/g, ' ').trim(), postcode });
  }
  return out;
}

function classify(desc: string): { bin_type: BinCollection['bin_type']; colour: string } | null {
  if (/textile/i.test(desc)) return null;
  if (/garden/i.test(desc)) return { bin_type: 'garden', colour: 'brown' };
  if (/food/i.test(desc)) return { bin_type: 'food', colour: 'unknown' };
  if (/plastic|cardboard/i.test(desc)) return { bin_type: 'recycling', colour: 'unknown' };
  if (/glass|cans|green\s+kerbside/i.test(desc)) return { bin_type: 'glass', colour: 'green' };
  if (/paper|blue\s+kerbside/i.test(desc)) return { bin_type: 'recycling', colour: 'blue' };
  if (/recycl/i.test(desc)) return { bin_type: 'recycling', colour: 'unknown' };
  if (/general|residual|refuse/i.test(desc)) return { bin_type: 'general', colour: 'unknown' };
  return { bin_type: 'other', colour: 'unknown' };
}

export function rowsToCollections(rows: NorthLincsCollection[], now: Date = new Date()): BinCollection[] {
  const today = londonToday(now);
  const out: BinCollection[] = [];
  for (const r of rows) {
    const date = (r.CollectionDate ?? '').trim().slice(0, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || date < today) continue;
    const desc = (r.BinCodeDescription || r.RoundType || r.ContainerDescription || '').replace(/\s+/g, ' ').trim();
    const kind = classify(desc);
    if (!kind) continue;
    out.push({
      bin_type: kind.bin_type,
      date,
      colour: kind.colour,
      frequency: 'unknown',
      notes: desc || undefined,
    });
  }
  // Paper boxes and plastic/card bins are both "recycling" and can share a
  // day, so dedupe on the council's description rather than the bin type.
  const seen = new Set<string>();
  return out
    .filter(c => {
      const key = `${c.date}:${c.notes ?? c.bin_type}`;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    })
    .sort((a, b) => a.date.localeCompare(b.date));
}

export const northLincolnshireAdapter: BinAdapter = {
  async lookupAddresses(rawPostcode: string): Promise<BinAddress[]> {
    const postcode = normalisePostcode(rawPostcode);
    const params = new URLSearchParams({ authority_code: AUTHORITY_CODE, search_term: postcode });
    const json = await getJson<{ Results?: NorthLincsLocation[] }>(`${BASE}/findlocation/search.json?${params}`);
    if (!json || typeof json !== 'object') throw new Error('North Lincolnshire: unexpected address response');
    if (!Array.isArray(json.Results)) return [];
    return locationsToAddresses(json.Results, postcode);
  },

  async getCollections(address: BinAddress): Promise<BinCollection[]> {
    const uprn = String(address.uprn).trim();
    if (!/^\d+$/.test(uprn)) throw new Error('North Lincolnshire: invalid UPRN');
    const params = new URLSearchParams({ no_collections: String(NO_COLLECTIONS), uprn });
    const json = await getJson<{ Collections?: NorthLincsCollection[] }>(`${BASE}/bin_collections?${params}`);
    if (!json || !Array.isArray(json.Collections)) {
      throw new Error('North Lincolnshire: unexpected collections response');
    }
    return rowsToCollections(json.Collections);
  },
};

export { GSS_CODE as NORTH_LINCOLNSHIRE_GSS_CODE };
