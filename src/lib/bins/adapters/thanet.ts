/**
 * Thanet District Council bin day adapter.
 * GSS: E07000114
 *
 * The "Your collection day" page on thanet.gov.uk is driven by a small
 * WordPress endpoint that answers JSON (sent as text/html):
 *
 *   GET /wp-content/mu-plugins/collection-day/incl/mu-collection-day-calls.php
 *       ?searchAddress=<postcode>  → { "<uprn>": "<address>", … }  ({} or [] when none)
 *       ?pAddress=<uprn>           → [{ name, type, nextDate: "dd/mm/yyyy at h:mmam", … }]
 *                                    or the literal "No Results Found"
 *
 * Each service row gives only its next collection date.
 */

import type { BinAdapter } from './base';
import type { BinAddress, BinCollection } from '../types';
import { assertNotBlocked, normalisePostcode, parseUkDate, safeFetch } from '../parsing';
import { londonDateKey } from '../collection-time';

const GSS_CODE = 'E07000114';
const ENDPOINT =
  'https://www.thanet.gov.uk/wp-content/mu-plugins/collection-day/incl/mu-collection-day-calls.php';
const TAG = 'Thanet';

export interface ThanetServiceRow {
  name?: string;
  type?: string;
  nextDate?: string;
}

const SERVICES: Record<string, { bin_type: BinCollection['bin_type']; colour: string; label: string }> = {
  Refuse: { bin_type: 'general', colour: 'black', label: 'Refuse' },
  BlueRecycling: { bin_type: 'recycling', colour: 'blue', label: 'Mixed recycling' },
  RedRecycling: { bin_type: 'recycling', colour: 'red', label: 'Paper and card (red bag)' },
  Food: { bin_type: 'food', colour: 'unknown', label: 'Food waste' },
  Garden: { bin_type: 'garden', colour: 'unknown', label: 'Garden waste' },
};

function titleCase(s: string): string {
  return s.toLowerCase().replace(/\b([a-z])/g, (m) => m.toUpperCase());
}

export function thanetAddresses(json: unknown, postcode: string): BinAddress[] {
  if (!json || typeof json !== 'object' || Array.isArray(json)) return [];
  const out: BinAddress[] = [];
  for (const [uprn, label] of Object.entries(json as Record<string, unknown>)) {
    if (!/^\d+$/.test(uprn) || typeof label !== 'string') continue;
    const display = titleCase(label.replace(/\s+/g, ' ').trim())
      .replace(new RegExp(`,?\\s*${postcode.replace(/\s+/g, '\\s*')}\\s*$`, 'i'), '')
      .replace(/^(\d+[A-Za-z]?),\s*/, '$1 ')
      .trim();
    if (!display) continue;
    out.push({ uprn, display, postcode });
  }
  return out;
}

export function thanetCollections(rows: ThanetServiceRow[], now: Date = new Date()): BinCollection[] {
  const today = londonDateKey(now);
  const out: BinCollection[] = [];
  for (const row of rows) {
    const date = parseUkDate(String(row.nextDate ?? '').split(' ')[0]);
    if (!date || date < today) continue;
    const svc = SERVICES[String(row.type ?? '')];
    out.push({
      bin_type: svc?.bin_type ?? 'other',
      date,
      colour: svc?.colour ?? 'unknown',
      frequency: 'unknown',
      notes: row.name?.trim() || svc?.label,
    });
  }
  return out.sort((a, b) => a.date.localeCompare(b.date) || a.bin_type.localeCompare(b.bin_type));
}

export const thanetAdapter: BinAdapter = {
  async lookupAddresses(rawPostcode: string): Promise<BinAddress[]> {
    const postcode = normalisePostcode(rawPostcode);
    const url = `${ENDPOINT}?${new URLSearchParams({ searchAddress: postcode })}`;
    const res = await safeFetch(url, { tag: TAG, headers: { Accept: 'application/json, text/plain, */*' } });
    const body = res ? await res.text() : null;
    assertNotBlocked(res, body, TAG);
    if (!res!.ok) throw new Error(`${TAG}: address lookup HTTP ${res!.status}`);
    const text = (body ?? '').trim();
    if (!text || text === 'No Results Found') return [];
    let json: unknown;
    try {
      json = JSON.parse(text);
    } catch {
      throw new Error(`${TAG}: unexpected address lookup response`);
    }
    return thanetAddresses(json, postcode);
  },

  async getCollections(address: BinAddress): Promise<BinCollection[]> {
    const url = `${ENDPOINT}?${new URLSearchParams({ pAddress: address.uprn })}`;
    const res = await safeFetch(url, { tag: TAG, headers: { Accept: 'application/json, text/plain, */*' } });
    if (!res) throw new Error(`${TAG}: collection lookup did not answer`);
    const text = (await res.text()).trim();
    assertNotBlocked(res, text, TAG);
    if (!res.ok) throw new Error(`${TAG}: collection lookup HTTP ${res.status}`);
    if (text === 'No Results Found') return [];
    let rows: unknown;
    try {
      rows = JSON.parse(text);
    } catch {
      throw new Error(`${TAG}: unexpected collection response`);
    }
    if (!Array.isArray(rows)) throw new Error(`${TAG}: unexpected collection response`);
    return thanetCollections(rows as ThanetServiceRow[]);
  },
};

export { GSS_CODE as THANET_GSS_CODE };
