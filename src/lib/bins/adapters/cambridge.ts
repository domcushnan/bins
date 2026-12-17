/**
 * Cambridge City Council bin day adapter.
 * GSS: E07000008
 *
 * Cambridge's "check when your bin will be emptied" page redirects to the
 * Greater Cambridge Shared Waste site (greatercambridgewaste.org), shared with
 * South Cambridgeshire. That site's bin calendar is backed by a public Azure
 * API Management service which answers plain JSON requests:
 *
 *   1. GET /wastecalendar/address/search/?postCode={pc}
 *        → [{ id, houseNumber, street, town, postCode }]   (id is the UPRN)
 *   2. GET /wastecalendar/collection/search/{uprn}/?numberOfCollections=N
 *        → { collections: [{ date, roundTypes: ["DOMESTIC", "RECYCLE", ...] }],
 *            showFoodWasteCollectionsFrom, ... }
 *
 * Each collection date lists the rounds due that day; we emit one entry per
 * round. Food rounds before `showFoodWasteCollectionsFrom` are not shown by
 * the council's page either, so we drop them too.
 */

import type { BinAdapter } from './base';
import type { BinAddress, BinCollection } from '../types';
import { dedupeCollections, normalisePostcode, redactUrl, safeFetch } from '../parsing';

const GSS_CODE = 'E07000008';
const API = 'https://servicelayer3c.azure-api.net/wastecalendar';
const NUMBER_OF_COLLECTIONS = 20;
const TAG = 'cambridge';

export interface CambridgeAddressRow {
  id?: string | number;
  houseNumber?: string;
  street?: string;
  town?: string;
  postCode?: string;
}

export interface CambridgeCollectionsResponse {
  collections?: Array<{ date?: string; roundTypes?: string[]; slippedCollection?: boolean }>;
  showFoodWasteCollectionsFrom?: string | null;
}

const ROUNDS: Record<string, { bin_type: BinCollection['bin_type']; colour: string; label: string }> = {
  DOMESTIC: { bin_type: 'general', colour: 'black', label: 'Black bin (general waste)' },
  RECYCLE: { bin_type: 'recycling', colour: 'blue', label: 'Blue bin (recycling)' },
  ORGANIC: { bin_type: 'garden', colour: 'green', label: 'Green bin (garden waste)' },
  FOOD: { bin_type: 'food', colour: 'unknown', label: 'Food waste caddy' },
};

function londonToday(now: Date): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Europe/London', year: 'numeric', month: '2-digit', day: '2-digit',
  }).format(now);
}

/** The London calendar date of an API timestamp ("2026-12-18T00:00:00Z"). */
function londonDate(raw: string): string | null {
  const plain = /^(\d{4}-\d{2}-\d{2})(?:T00:00:00(?:\.0+)?)?$/.exec(raw);
  if (plain) return plain[1];
  const d = new Date(raw);
  if (Number.isNaN(d.getTime())) return null;
  return londonToday(d);
}

function titleCase(s: string): string {
  return s.toLowerCase().replace(/\b([a-z])/g, c => c.toUpperCase());
}

export function rowsToAddresses(rows: CambridgeAddressRow[], postcode: string): BinAddress[] {
  const out: BinAddress[] = [];
  for (const r of rows) {
    const uprn = r.id === undefined || r.id === null ? '' : String(r.id).trim();
    if (!/^\d+$/.test(uprn)) continue;
    const first = [r.houseNumber, r.street].map(s => (s ?? '').trim()).filter(Boolean).join(' ');
    const display = [first, (r.town ?? '').trim()].filter(Boolean).map(titleCase).join(', ');
    out.push({ uprn, display: display || uprn, postcode: normalisePostcode(r.postCode || postcode) });
  }
  return out;
}

export function parseCollections(
  body: CambridgeCollectionsResponse,
  now: Date = new Date(),
): BinCollection[] {
  const today = londonToday(now);
  const foodFrom = body.showFoodWasteCollectionsFrom
    ? londonDate(body.showFoodWasteCollectionsFrom)
    : null;
  const out: BinCollection[] = [];
  for (const c of body.collections ?? []) {
    const date = c.date ? londonDate(c.date) : null;
    if (!date || date < today) continue;
    for (const round of c.roundTypes ?? []) {
      const key = round.trim().toUpperCase();
      if (key === 'FOOD' && foodFrom && date < foodFrom) continue;
      const known = ROUNDS[key];
      out.push({
        bin_type: known?.bin_type ?? 'other',
        date,
        colour: known?.colour ?? 'unknown',
        frequency: key === 'FOOD' ? 'weekly' : 'fortnightly',
        notes: known?.label ?? titleCase(round),
      });
    }
  }
  return dedupeCollections(out).sort((a, b) => a.date.localeCompare(b.date));
}

async function fetchJson(url: string): Promise<{ status: number; body: unknown }> {
  const res = await safeFetch(url, { headers: { Accept: 'application/json' }, tag: TAG });
  if (!res) throw new Error(`Cambridge waste API unreachable (${redactUrl(url)})`);
  const text = await res.text();
  try {
    return { status: res.status, body: JSON.parse(text) as unknown };
  } catch {
    throw new Error(`Cambridge waste API HTTP ${res.status}, non-JSON body (${redactUrl(url)})`);
  }
}

export const cambridgeAdapter: BinAdapter = {
  async lookupAddresses(rawPostcode: string): Promise<BinAddress[]> {
    const postcode = normalisePostcode(rawPostcode);
    const url = `${API}/address/search/?postCode=${encodeURIComponent(postcode.replace(/\s/g, ''))}`;
    const { status, body } = await fetchJson(url);
    // An unknown postcode comes back as HTTP 400 with an empty array.
    if (Array.isArray(body) && body.length === 0 && (status === 200 || status === 400)) return [];
    if (status !== 200) throw new Error(`Cambridge waste API HTTP ${status} (${redactUrl(url)})`);
    if (!Array.isArray(body)) throw new Error('Cambridge waste API: unexpected address response');
    return rowsToAddresses(body as CambridgeAddressRow[], postcode);
  },

  async getCollections(address: BinAddress): Promise<BinCollection[]> {
    const uprn = String(address.uprn).trim();
    if (!/^\d+$/.test(uprn)) throw new Error('Cambridge waste API: invalid UPRN');
    const url = `${API}/collection/search/${uprn}/?numberOfCollections=${NUMBER_OF_COLLECTIONS}`;
    const { status, body } = await fetchJson(url);
    if (status !== 200) throw new Error(`Cambridge waste API HTTP ${status} (${redactUrl(url)})`);
    const data = body as CambridgeCollectionsResponse | null;
    if (!data || typeof data !== 'object' || !Array.isArray(data.collections)) {
      throw new Error('Cambridge waste API: unexpected collections response');
    }
    return parseCollections(data);
  },
};

export { GSS_CODE as CAMBRIDGE_GSS_CODE };
