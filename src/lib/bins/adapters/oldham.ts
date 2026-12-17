/**
 * Oldham Metropolitan Borough Council bin day adapter.
 * GSS: E08000004
 *
 * The council's "Check your bin collection day" page (www.oldham.gov.uk,
 * info/200281/.../3382) embeds a small widget whose script talks to a JSON
 * service named in the widget's `data-bin-api` attribute:
 *
 *   GET services.oldham.gov.uk/oldham-bins.php?action=addresses&postcode=OL1 1AA
 *       → [{ uprn, address }, ...]
 *   GET services.oldham.gov.uk/oldham-bins.php?action=property&uprn=…
 *       → { collectionDay, collections: [{ date: 'YYYY-MM-DD', bin: 'Grey', day }],
 *           collectionsStatus, round: { label, calendarUrl, … }, … }
 *
 * Plain GETs, no session or token. Bins are named by colour only; the
 * council's "What goes in which bin" page gives the meaning:
 *   Grey  – general rubbish
 *   Blue  – paper and cardboard
 *   Brown – plastics, glass and metal
 *   Green – food and garden waste
 *
 * (The older portal.oldham.gov.uk/bincollectiondates checker now redirects
 * to a 404.)
 */

import type { BinAdapter } from './base';
import type { BinAddress, BinCollection } from '../types';
import { normalisePostcode, safeFetch } from '../parsing';

const GSS_CODE = 'E08000004';
const API_URL = 'https://services.oldham.gov.uk/oldham-bins.php';
const TAG = 'oldham';

export interface OldhamAddressRow {
  uprn?: string | number | null;
  address?: string | null;
}

export interface OldhamCollectionRow {
  date?: string | null;
  bin?: string | null;
  day?: string | null;
}

export interface OldhamProperty {
  collectionDay?: string | null;
  collections?: OldhamCollectionRow[] | null;
  collectionsStatus?: string | null;
}

interface BinMeaning {
  bin_type: BinCollection['bin_type'];
  notes: string;
}

/** Oldham's bin colours, as described on the council's own site. */
const BIN_COLOURS: Record<string, BinMeaning> = {
  grey: { bin_type: 'general', notes: 'Grey bin: general rubbish' },
  blue: { bin_type: 'recycling', notes: 'Blue bin: paper and cardboard' },
  brown: { bin_type: 'recycling', notes: 'Brown bin: plastics, glass and metal' },
  green: { bin_type: 'garden', notes: 'Green bin: food and garden waste' },
};

function apiUrl(action: string, params: Record<string, string>): string {
  return `${API_URL}?${new URLSearchParams({ action, ...params }).toString()}`;
}

async function getJson<T>(url: string): Promise<T | null> {
  const res = await safeFetch(url, { tag: TAG, headers: { Accept: 'application/json' } });
  if (!res) throw new Error('Oldham bin service unreachable');
  // The service answers 404 for an unknown UPRN and 400 for a bad postcode.
  if (res.status === 404 || res.status === 400) return null;
  if (!res.ok) throw new Error(`Oldham bin service HTTP ${res.status}`);
  try {
    return (await res.json()) as T;
  } catch {
    throw new Error('Oldham bin service returned invalid JSON');
  }
}

/** Keep real property rows only: no blanks, placeholders or repeated UPRNs. */
export function parseOldhamAddresses(rows: unknown, postcode: string): BinAddress[] {
  if (!Array.isArray(rows)) return [];
  const seen = new Set<string>();
  const out: BinAddress[] = [];
  for (const row of rows as OldhamAddressRow[]) {
    if (!row || typeof row !== 'object') continue;
    const uprn = String(row.uprn ?? '').trim();
    const display = String(row.address ?? '').replace(/\s+/g, ' ').trim();
    if (!/^\d+$/.test(uprn) || /^0+$/.test(uprn)) continue;
    if (!display || /choose|select|please|^address$/i.test(display)) continue;
    if (seen.has(uprn)) continue;
    seen.add(uprn);
    out.push({ uprn, display, postcode });
  }
  return out;
}

/** London-local YYYY-MM-DD for "today". */
function todayKey(now: Date): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Europe/London', year: 'numeric', month: '2-digit', day: '2-digit',
  }).format(now);
}

export function parseOldhamCollections(
  data: OldhamProperty | null | undefined,
  now: Date = new Date(),
): BinCollection[] {
  const rows = Array.isArray(data?.collections) ? data!.collections! : [];
  const today = todayKey(now);
  const seen = new Set<string>();
  const out: BinCollection[] = [];
  for (const row of rows) {
    const date = String(row?.date ?? '').slice(0, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || date < today) continue;
    const colour = String(row?.bin ?? '').trim().toLowerCase();
    if (!colour) continue;
    const meaning = BIN_COLOURS[colour];
    // Blue and brown are both recycling and often share a date, so dedupe on
    // colour rather than bin type.
    const key = `${date}:${colour}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({
      bin_type: meaning?.bin_type ?? 'other',
      date,
      colour,
      frequency: 'unknown',
      notes: meaning?.notes ?? `${colour.charAt(0).toUpperCase()}${colour.slice(1)} bin`,
    });
  }
  return out.sort((a, b) => a.date.localeCompare(b.date) || a.colour.localeCompare(b.colour));
}

export const oldhamAdapter: BinAdapter = {
  async lookupAddresses(rawPostcode: string): Promise<BinAddress[]> {
    const postcode = normalisePostcode(rawPostcode);
    const rows = await getJson<unknown>(apiUrl('addresses', { postcode }));
    return parseOldhamAddresses(rows, postcode);
  },

  async getCollections(address: BinAddress): Promise<BinCollection[]> {
    const uprn = String(address.uprn).trim();
    if (!/^\d+$/.test(uprn)) return [];
    const data = await getJson<OldhamProperty>(apiUrl('property', { uprn }));
    if (data?.collectionsStatus === 'unavailable') {
      throw new Error('Oldham bin service: collection dates unavailable');
    }
    return parseOldhamCollections(data);
  },
};

export { GSS_CODE as OLDHAM_GSS_CODE };
