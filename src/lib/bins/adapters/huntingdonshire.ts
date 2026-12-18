/**
 * Huntingdonshire District Council bin day adapter.
 * GSS: E07000011
 *
 * Huntingdonshire's refuse calendar (huntingdonshire.gov.uk/refuse-calendar)
 * is served from the same Azure API Management waste-calendar service as the
 * Greater Cambridge councils, selected with `authority=HDC`. Plain JSON:
 *
 *   1. GET /wastecalendar/address/search/?postCode={pc}&authority=HDC
 *        → [{ id, houseNumber, street, town, postCode }]   (id is the UPRN)
 *   2. GET /wastecalendar/collection/search/{uprn}/?authority=HDC&numberOfCollections=N
 *        → { collections: [{ date, roundTypes: ["Refuse", "Recycling", "Garden", "Food"] }] }
 *
 * Address rows have the same shape as Cambridge's, so that mapping is shared.
 * Huntingdonshire's round names and bin colours differ, so the schedule is
 * parsed here: black bin (refuse), blue (recycling), green (garden), grey
 * food bin.
 */

import type { BinAdapter } from './base';
import type { BinAddress, BinCollection } from '../types';
import { dedupeCollections, normalisePostcode, redactUrl, safeFetch } from '../parsing';
import { rowsToAddresses, type CambridgeAddressRow } from './cambridge';

const GSS_CODE = 'E07000011';
const API = 'https://servicelayer3c.azure-api.net/wastecalendar';
const AUTHORITY = 'HDC';
const NUMBER_OF_COLLECTIONS = 20;
const TAG = 'huntingdonshire';

export interface HuntingdonshireCollectionsResponse {
  collections?: Array<{ date?: string; roundTypes?: string[]; slippedCollection?: boolean }>;
}

const ROUNDS: Record<string, { bin_type: BinCollection['bin_type']; colour: string; label: string; frequency: BinCollection['frequency'] }> = {
  REFUSE: { bin_type: 'general', colour: 'black', label: 'Black bin (normal waste)', frequency: 'fortnightly' },
  DOMESTIC: { bin_type: 'general', colour: 'black', label: 'Black bin (normal waste)', frequency: 'fortnightly' },
  RECYCLING: { bin_type: 'recycling', colour: 'blue', label: 'Blue bin (recycling)', frequency: 'fortnightly' },
  RECYCLE: { bin_type: 'recycling', colour: 'blue', label: 'Blue bin (recycling)', frequency: 'fortnightly' },
  GARDEN: { bin_type: 'garden', colour: 'green', label: 'Green bin (garden waste)', frequency: 'fortnightly' },
  ORGANIC: { bin_type: 'garden', colour: 'green', label: 'Green bin (garden waste)', frequency: 'fortnightly' },
  FOOD: { bin_type: 'food', colour: 'grey', label: 'Food waste bin', frequency: 'weekly' },
};

function londonToday(now: Date): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Europe/London', year: 'numeric', month: '2-digit', day: '2-digit',
  }).format(now);
}

/** The calendar date of an API timestamp such as "2026-12-22T00:00:00Z". */
function apiDate(raw: string): string | null {
  const m = /^(\d{4}-\d{2}-\d{2})(?:T00:00:00(?:\.0+)?Z?)?$/.exec(raw.trim());
  if (m) return m[1];
  const d = new Date(raw);
  return Number.isNaN(d.getTime()) ? null : londonToday(d);
}

export function parseHuntingdonshireCollections(
  body: HuntingdonshireCollectionsResponse,
  now: Date = new Date(),
): BinCollection[] {
  const today = londonToday(now);
  const out: BinCollection[] = [];
  for (const c of body.collections ?? []) {
    const date = c.date ? apiDate(c.date) : null;
    if (!date || date < today) continue;
    for (const round of c.roundTypes ?? []) {
      const name = round.trim();
      const known = ROUNDS[name.toUpperCase()];
      out.push({
        bin_type: known?.bin_type ?? 'other',
        date,
        colour: known?.colour ?? 'unknown',
        frequency: known?.frequency ?? 'unknown',
        notes: known?.label ?? name,
      });
    }
  }
  return dedupeCollections(out).sort((a, b) => a.date.localeCompare(b.date));
}

async function fetchJson(url: string): Promise<{ status: number; body: unknown }> {
  const res = await safeFetch(url, { headers: { Accept: 'application/json' }, tag: TAG });
  if (!res) throw new Error(`Huntingdonshire waste API unreachable (${redactUrl(url)})`);
  const text = await res.text();
  try {
    return { status: res.status, body: JSON.parse(text) as unknown };
  } catch {
    throw new Error(`Huntingdonshire waste API HTTP ${res.status}, non-JSON body (${redactUrl(url)})`);
  }
}

export const huntingdonshireAdapter: BinAdapter = {
  async lookupAddresses(rawPostcode: string): Promise<BinAddress[]> {
    const postcode = normalisePostcode(rawPostcode);
    const params = new URLSearchParams({ postCode: postcode.replace(/\s/g, ''), authority: AUTHORITY });
    const url = `${API}/address/search/?${params}`;
    const { status, body } = await fetchJson(url);
    // An unknown postcode comes back as HTTP 400 with an empty array.
    if (Array.isArray(body) && body.length === 0 && (status === 200 || status === 400)) return [];
    if (status !== 200) throw new Error(`Huntingdonshire waste API HTTP ${status} (${redactUrl(url)})`);
    if (!Array.isArray(body)) throw new Error('Huntingdonshire waste API: unexpected address response');
    return rowsToAddresses(body as CambridgeAddressRow[], postcode);
  },

  async getCollections(address: BinAddress): Promise<BinCollection[]> {
    const uprn = String(address.uprn).trim();
    if (!/^\d+$/.test(uprn)) throw new Error('Huntingdonshire waste API: invalid UPRN');
    const params = new URLSearchParams({ authority: AUTHORITY, numberOfCollections: String(NUMBER_OF_COLLECTIONS) });
    const url = `${API}/collection/search/${uprn}/?${params}`;
    const { status, body } = await fetchJson(url);
    if (status !== 200) throw new Error(`Huntingdonshire waste API HTTP ${status} (${redactUrl(url)})`);
    const data = body as HuntingdonshireCollectionsResponse | null;
    if (!data || typeof data !== 'object' || !Array.isArray(data.collections)) {
      throw new Error('Huntingdonshire waste API: unexpected collections response');
    }
    return parseHuntingdonshireCollections(data);
  },
};

export { GSS_CODE as HUNTINGDONSHIRE_GSS_CODE };
