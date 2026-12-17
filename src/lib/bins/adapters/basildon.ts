/**
 * Basildon Borough Council bin day adapter.
 * GSS: E07000066
 *
 * The council's "where I live" page (mybasildon.powerappsportals.com) calls a
 * small JSON API on basildonportal.azurewebsites.net from its own script. No
 * session or token is involved:
 *
 *   1. POST /api/listPropertiesByPostcode   {"postcode": "..."}
 *        → { properties: [{ uprn, line1, houseno, street }] }
 *   2. POST /api/getPropertyRefuseInformation {"uprn": "..."}
 *        → { refuse: { available_services: { general_waste: {...}, ... } } }
 *
 * Each service carries the current and next collection (ISO dates, with an
 * `*_active` flag that is false when that collection is suspended). Bulky
 * waste is a bookable service rather than a round, so it is skipped.
 */

import type { BinAdapter } from './base';
import type { BinAddress, BinCollection } from '../types';
import { londonDateKey } from '../collection-time';
import { dedupeCollections, inferFrequency, normalisePostcode, redactUrl, safeFetch } from '../parsing';

const GSS_CODE = 'E07000066';
const API = 'https://basildonportal.azurewebsites.net/api';
const PROPERTIES_URL = `${API}/listPropertiesByPostcode`;
const REFUSE_URL = `${API}/getPropertyRefuseInformation`;
const TAG = 'basildon';

export interface BasildonProperty {
  uprn?: string | number;
  line1?: string;
  houseno?: string;
  street?: string;
}

export interface BasildonService {
  name?: string;
  container?: string;
  frequency?: string;
  current_collection_active?: boolean;
  current_collection_date?: string | null;
  current_collection_reason?: string | null;
  next_collection_active?: boolean;
  next_collection_date?: string | null;
  next_collection_reason?: string | null;
  subscription?: { active?: boolean } | null;
  booking?: unknown;
}

/** Service key → our bin type. Keys the council might add later fall back to the name. */
const SERVICE_TYPES: Record<string, BinCollection['bin_type']> = {
  general_waste: 'general',
  glass_waste: 'glass',
  papercard_waste: 'recycling',
  plasticcans_waste: 'recycling',
  food_waste: 'food',
  green_waste: 'garden',
};

/** Container name → colour, as the council labels them. */
function colourFor(container: string): string {
  const c = container.toLowerCase();
  if (c.includes('black')) return 'black';
  if (c.includes('orange')) return 'orange';
  if (c.includes('blue')) return 'blue';
  if (c.includes('white')) return 'white';
  if (c.includes('red')) return 'red';
  if (c.includes('green')) return 'green';
  if (c.includes('grey')) return 'grey';
  return 'unknown';
}

function typeFromName(name: string): BinCollection['bin_type'] {
  if (/food/i.test(name)) return 'food';
  if (/garden/i.test(name)) return 'garden';
  if (/glass/i.test(name)) return 'glass';
  if (/recycl|paper|plastic/i.test(name)) return 'recycling';
  if (/non-recyclable|refuse|general/i.test(name)) return 'general';
  return 'other';
}

async function postJson<T>(url: string, body: Record<string, string>): Promise<T> {
  const res = await safeFetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json; charset=utf-8', Accept: 'application/json' },
    body: JSON.stringify(body),
    tag: TAG,
  });
  if (!res) throw new Error(`Basildon API unreachable (${redactUrl(url)})`);
  if (!res.ok) throw new Error(`Basildon API HTTP ${res.status} (${redactUrl(url)})`);
  try {
    return (await res.json()) as T;
  } catch {
    throw new Error(`Basildon API returned non-JSON (${redactUrl(url)})`);
  }
}

export function propertiesToAddresses(rows: BasildonProperty[], postcode: string): BinAddress[] {
  return rows
    .filter(r => r.uprn !== undefined && r.uprn !== null && /^\d+$/.test(String(r.uprn).trim()))
    .map(r => ({
      uprn: String(r.uprn).trim(),
      display: (r.line1 || [r.houseno, r.street].filter(Boolean).join(' ')).replace(/\s+/g, ' ').trim(),
      postcode,
    }));
}

export function servicesToCollections(
  services: Record<string, BasildonService | null | undefined>,
  now: Date = new Date(),
): BinCollection[] {
  const today = londonDateKey(now);
  const out: BinCollection[] = [];
  for (const [key, svc] of Object.entries(services)) {
    if (!svc || key === 'bulky_waste' || svc.booking !== undefined) continue;
    // Garden waste is a subscription; skip it when the council says it has lapsed.
    if (svc.subscription && svc.subscription.active === false) continue;
    const name = (svc.name ?? '').trim();
    const bin_type = SERVICE_TYPES[key] ?? typeFromName(name);
    const colour = colourFor(svc.container ?? name);
    const frequency = inferFrequency(svc.frequency ?? '');
    const slots: Array<[boolean | undefined, string | null | undefined, string | null | undefined]> = [
      [svc.current_collection_active, svc.current_collection_date, svc.current_collection_reason],
      [svc.next_collection_active, svc.next_collection_date, svc.next_collection_reason],
    ];
    for (const [active, raw, reason] of slots) {
      if (active === false || !raw) continue;
      const date = raw.slice(0, 10);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || date < today) continue;
      const notes = [name, reason].filter(Boolean).join(' · ') || undefined;
      out.push({ bin_type, date, colour, frequency, notes });
    }
  }
  return dedupeCollections(out).sort((a, b) => a.date.localeCompare(b.date));
}

export const basildonAdapter: BinAdapter = {
  async lookupAddresses(rawPostcode: string): Promise<BinAddress[]> {
    const postcode = normalisePostcode(rawPostcode);
    const data = await postJson<{ properties?: BasildonProperty[] }>(PROPERTIES_URL, { postcode });
    if (!data || !Array.isArray(data.properties)) {
      throw new Error('Basildon API: unexpected address response');
    }
    return propertiesToAddresses(data.properties, postcode);
  },

  async getCollections(address: BinAddress): Promise<BinCollection[]> {
    const uprn = String(address.uprn).trim();
    if (!/^\d+$/.test(uprn)) throw new Error('Basildon: invalid UPRN');
    const data = await postJson<{ refuse?: { available_services?: Record<string, BasildonService> } }>(
      REFUSE_URL,
      { uprn },
    );
    const services = data?.refuse?.available_services;
    if (!services || typeof services !== 'object') {
      throw new Error('Basildon API: unexpected refuse response');
    }
    return servicesToCollections(services);
  },
};

export { GSS_CODE as BASILDON_GSS_CODE };
