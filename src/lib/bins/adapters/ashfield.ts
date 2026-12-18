/**
 * Ashfield District Council bin day adapter.
 * GSS: E07000170
 *
 * The council's "bin collection calendar" page (www.ashfield.gov.uk) is backed
 * by two small JSON endpoints on the same site, which its own script calls:
 *
 *   lookupAddresses
 *     GET /api/address/search/<postcode>
 *       → an OS Places style answer: { header, results: [{ DPA: { UPRN,
 *         ADDRESS, POSTCODE, … } }] }; `results` is absent when nothing matched
 *
 *   getCollections
 *     GET /api/address/collections/<uprn>
 *       → { success, collections: [{ service, round, day,
 *         date: "24/12/2026 00:00:00" }] }
 *
 * Lid colours follow the council's "what goes in my bin" guide: red for
 * general waste, green for recycling, blue for glass, brown for garden.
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
import { londonToday } from './_localgov-strict';

export const ASHFIELD_GSS_CODE = 'E07000170';
const BASE = 'https://www.ashfield.gov.uk/api/address';
const NAME = 'Ashfield';

interface AshfieldDpa {
  UPRN?: string | number;
  ADDRESS?: string;
  POSTCODE?: string;
}

interface AshfieldSearch {
  header?: unknown;
  results?: Array<{ DPA?: AshfieldDpa }>;
}

interface AshfieldCollection {
  service?: string;
  round?: string;
  date?: string;
}

/** Turn the address search answer into addresses. Throws on an unknown shape. */
export function parseAshfieldAddresses(data: unknown, postcode: string): BinAddress[] {
  if (!data || typeof data !== 'object' || !('header' in data || 'results' in data)) {
    throw new Error('Ashfield: unexpected address search response');
  }
  const results = (data as AshfieldSearch).results ?? [];
  const tail = new RegExp(`,?\\s*${postcode.replace(/\s+/g, '\\s*')}\\s*$`, 'i');
  const seen = new Set<string>();
  const out: BinAddress[] = [];
  for (const r of results) {
    const dpa = r.DPA;
    const uprn = dpa?.UPRN !== undefined ? String(dpa.UPRN).trim() : '';
    if (!dpa || !/^\d+$/.test(uprn) || seen.has(uprn)) continue;
    const display = (dpa.ADDRESS ?? '').replace(tail, '').trim();
    if (!display) continue;
    seen.add(uprn);
    out.push({ uprn, display, postcode: dpa.POSTCODE?.trim() || postcode });
  }
  return out;
}

function binType(service: string): BinCollection['bin_type'] {
  if (/glass/i.test(service)) return 'glass';
  if (/garden/i.test(service)) return 'garden';
  if (/food/i.test(service)) return 'food';
  if (/recycl/i.test(service)) return 'recycling';
  if (/residual|refuse|general|domestic waste/i.test(service)) return 'general';
  return 'other';
}

function colour(type: BinCollection['bin_type'], round: string): string {
  switch (type) {
    case 'general': return 'red';
    case 'recycling': return 'green';
    case 'glass': return 'blue';
    case 'garden': return 'brown';
    default: {
      const m = /(red|green|blue|brown|black|grey)$/i.exec(round);
      return m ? m[1].toLowerCase() : 'unknown';
    }
  }
}

function frequency(type: BinCollection['bin_type']): BinCollection['frequency'] {
  if (type === 'general' || type === 'recycling' || type === 'garden') return 'fortnightly';
  return 'unknown';
}

/** Turn the collections answer into upcoming collections (London time). */
export function parseAshfieldCollections(data: unknown, now: Date = new Date()): BinCollection[] {
  const failed = data as { success?: unknown; errorDescription?: unknown } | null;
  if (failed?.success === false && /no results/i.test(String(failed.errorDescription ?? ''))) {
    // The service's answer for a property with no scheduled rounds.
    return [];
  }
  if (!data || typeof data !== 'object' || !Array.isArray((data as { collections?: unknown }).collections)) {
    throw new Error('Ashfield: unexpected collections response');
  }
  const today = londonToday(now);
  const out: BinCollection[] = [];
  for (const c of (data as { collections: AshfieldCollection[] }).collections) {
    const date = c.date ? parseUkDate(c.date.split(' ')[0]) : null;
    if (!date || date < today) continue;
    const service = (c.service ?? '').trim();
    const type = binType(service);
    out.push({
      bin_type: type,
      date,
      colour: colour(type, (c.round ?? '').trim()),
      frequency: frequency(type),
      notes: service.replace(/\s+Collection Service$/i, '') || undefined,
    });
  }
  return dedupeCollections(out).sort((a, b) => a.date.localeCompare(b.date));
}

async function getJson(url: string, lookup: boolean): Promise<unknown> {
  const res = await safeFetch(url, { tag: NAME });
  const text = res ? await res.text() : null;
  if (lookup) assertNotBlocked(res, text, NAME);
  if (!res) throw new Error(`${NAME}: council site did not answer (${redactUrl(url)})`);
  if (!res.ok) throw new Error(`${NAME} HTTP ${res.status} (${redactUrl(url)})`);
  try {
    // Asked for JSON explicitly, the search endpoint wraps its answer in a JSON string.
    const data: unknown = JSON.parse(text ?? '');
    return typeof data === 'string' ? JSON.parse(data) : data;
  } catch {
    throw new Error(`${NAME}: response was not JSON (${redactUrl(url)})`);
  }
}

export const ashfieldAdapter: BinAdapter = {
  async lookupAddresses(rawPostcode: string): Promise<BinAddress[]> {
    const postcode = normalisePostcode(rawPostcode);
    const data = await getJson(`${BASE}/search/${encodeURIComponent(postcode.replace(/\s+/g, ''))}`, true);
    return parseAshfieldAddresses(data, postcode);
  },

  async getCollections(address: BinAddress): Promise<BinCollection[]> {
    if (!/^\d+$/.test(address.uprn)) throw new Error('Ashfield: invalid UPRN');
    const data = await getJson(`${BASE}/collections/${address.uprn}`, false);
    return parseAshfieldCollections(data);
  },
};
