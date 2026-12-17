/**
 * West Northamptonshire Council bin day adapter.
 * GSS: E06000062
 *
 * The council's "Bin collection day" page (westnorthants.gov.uk) is a Next.js
 * app whose bin finder calls the council's own public API host. No session or
 * token is needed:
 *
 *   1. GET api.westnorthants.digital/address-search/postcode/{PC-no-spaces}
 *        ?address=&defaultSearch=false&recordLimit=…
 *        → { addresses: [{ uprn, single_line_address, unitary, … }] }
 *   2. GET api.westnorthants.digital/openapi/v1/unified-waste-collections/{uprn}
 *        → { collectionItems: [{ date: "YYYY-MM-DD", type }], calendar }
 *
 * Bin colours differ between the former district areas, so only refuse gets
 * one; the API's type names say nothing about colour.
 *
 * Postcodes on the border can return North Northamptonshire properties too;
 * the address search tags each with its unitary, so we keep West's only.
 */

import type { BinAdapter } from './base';
import type { BinAddress, BinCollection } from '../types';
import { dedupeCollections, normalisePostcode, safeFetch } from '../parsing';

const GSS_CODE = 'E06000062';
const API = 'https://api.westnorthants.digital';
const TAG = 'west-northamptonshire';
const RECORD_LIMIT = 200;

export interface WestNorthantsAddress {
  uprn?: string | number | null;
  single_line_address?: string | null;
  postcode?: string | null;
  unitary?: string | null;
}

export interface WestNorthantsItem {
  date?: string | null;
  type?: string | null;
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
  if (!res) throw new Error(`West Northamptonshire: request to ${new URL(url).host} failed`);
  if (!res.ok) throw new Error(`West Northamptonshire HTTP ${res.status}`);
  try {
    return (await res.json()) as T;
  } catch {
    throw new Error('West Northamptonshire: unexpected response (not JSON)');
  }
}

export function rowsToAddresses(rows: WestNorthantsAddress[], postcode: string): BinAddress[] {
  const out: BinAddress[] = [];
  const seen = new Set<string>();
  for (const r of rows) {
    if (r.unitary && r.unitary.trim().toLowerCase() !== 'west') continue;
    const uprn = r.uprn === undefined || r.uprn === null ? '' : String(r.uprn).trim();
    if (!/^\d+$/.test(uprn) || seen.has(uprn)) continue;
    seen.add(uprn);
    out.push({
      uprn,
      display: (r.single_line_address ?? '').replace(/\s+/g, ' ').trim(),
      postcode: r.postcode ? normalisePostcode(r.postcode) : postcode,
    });
  }
  return out;
}

const TYPES: Record<string, { bin_type: BinCollection['bin_type']; colour: string; label: string }> = {
  refuse: { bin_type: 'general', colour: 'black', label: 'Waste' },
  waste: { bin_type: 'general', colour: 'black', label: 'Waste' },
  sacks: { bin_type: 'general', colour: 'black', label: 'Waste sacks' },
  recycling: { bin_type: 'recycling', colour: 'unknown', label: 'Recycling' },
  'recycling-boxes': { bin_type: 'recycling', colour: 'unknown', label: 'Recycling sacks' },
  recycling_boxes: { bin_type: 'recycling', colour: 'unknown', label: 'Recycling sacks' },
  garden: { bin_type: 'garden', colour: 'unknown', label: 'Garden waste' },
  food: { bin_type: 'food', colour: 'unknown', label: 'Food caddy' },
};

export function itemsToCollections(items: WestNorthantsItem[], now: Date = new Date()): BinCollection[] {
  const today = londonToday(now);
  const out: BinCollection[] = [];
  for (const it of items) {
    const date = (it.date ?? '').slice(0, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || date < today) continue;
    const key = (it.type ?? '').trim().toLowerCase();
    const known = TYPES[key];
    out.push({
      bin_type: known?.bin_type ?? 'other',
      date,
      colour: known?.colour ?? 'unknown',
      frequency: 'unknown',
      notes: known?.label ?? (key || undefined),
    });
  }
  return dedupeCollections(out).sort((a, b) => a.date.localeCompare(b.date));
}

export const westNorthamptonshireAdapter: BinAdapter = {
  async lookupAddresses(rawPostcode: string): Promise<BinAddress[]> {
    const postcode = normalisePostcode(rawPostcode);
    const compact = postcode.replace(/ /g, '');
    const json = await getJson<{ addresses?: WestNorthantsAddress[] }>(
      `${API}/address-search/postcode/${encodeURIComponent(compact)}` +
        `?address=&defaultSearch=false&recordLimit=${RECORD_LIMIT}`,
    );
    if (!json || typeof json !== 'object') throw new Error('West Northamptonshire: unexpected address response');
    if (!Array.isArray(json.addresses)) return [];
    return rowsToAddresses(json.addresses, postcode);
  },

  async getCollections(address: BinAddress): Promise<BinCollection[]> {
    const uprn = String(address.uprn).trim();
    if (!/^\d+$/.test(uprn)) throw new Error('West Northamptonshire: invalid UPRN');
    const json = await getJson<{ collectionItems?: WestNorthantsItem[] }>(
      `${API}/openapi/v1/unified-waste-collections/${uprn}`,
    );
    if (!json || typeof json !== 'object') throw new Error('West Northamptonshire: unexpected collections response');
    return itemsToCollections(Array.isArray(json.collectionItems) ? json.collectionItems : []);
  },
};

export { GSS_CODE as WEST_NORTHAMPTONSHIRE_GSS_CODE };
