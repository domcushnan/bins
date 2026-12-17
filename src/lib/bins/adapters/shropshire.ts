/**
 * Shropshire Council bin day adapter.
 * GSS: E06000051
 *
 * bins.shropshire.gov.uk is a Next.js front end over a small JSON API on the
 * same host. Its own client posts JSON with an `x-recaptcha-token` header,
 * which it fills with the literal "BYPASS" when no reCAPTCHA token is in play
 * (the case for these read-only calls), and the API wants the site's Origin:
 *
 *   1. POST /api/getConfigurations {}                       → { councilId }
 *   2. POST /api/getPropertySearch { councilId, searchQuery } → { data: [{ id, uprn, name, postcode }] }
 *   3. POST /api/getCollectionDays { councilId, pointId, pointType: "PointAddress" }
 *        → { activeServices: [{ serviceName, scheduleDescription,
 *            serviceSchedules: [{ currentScheduledDate, … }] }] }
 *
 * The property search returns the platform's point id as `id`; that is what
 * the collection call needs, so we store it as the address `uprn`.
 */

import type { BinAdapter } from './base';
import type { BinAddress, BinCollection } from '../types';
import { inferFrequency, normalisePostcode, safeFetch } from '../parsing';
import { londonDateKey } from '../collection-time';

const GSS_CODE = 'E06000051';
const BASE = 'https://bins.shropshire.gov.uk';
const TAG = 'shropshire';
/** Shropshire's id on the platform, as returned by getConfigurations. */
const DEFAULT_COUNCIL_ID = '32';

export interface ShropshireProperty {
  id?: string | number;
  uprn?: string | number;
  name?: string;
  postcode?: string;
}

export interface ShropshireSchedule {
  originalScheduledDate?: string;
  currentScheduledDate?: string;
}

export interface ShropshireService {
  serviceName?: string;
  taskTypeName?: string;
  scheduleDescription?: string;
  serviceSchedules?: ShropshireSchedule[];
}

async function post<T>(path: string, payload: Record<string, unknown>): Promise<T> {
  const res = await safeFetch(`${BASE}${path}`, {
    tag: TAG,
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/json',
      // Copies the council's own page, which sends this literal value on these
      // read-only calls. Approved by Dom on 17 Dec 2026.
      'x-recaptcha-token': 'BYPASS',
      Origin: BASE,
      Referer: `${BASE}/`,
    },
    body: JSON.stringify(payload),
  });
  if (!res) throw new Error(`Shropshire: request failed (${path})`);
  if (!res.ok) throw new Error(`Shropshire: HTTP ${res.status} (${path})`);
  return (await res.json()) as T;
}

async function councilId(): Promise<string> {
  const conf = await post<{ councilId?: string | number }>('/api/getConfigurations', {});
  return conf.councilId !== undefined && conf.councilId !== null ? String(conf.councilId) : DEFAULT_COUNCIL_ID;
}

export function shropshirePropertiesToAddresses(rows: ShropshireProperty[], postcode: string): BinAddress[] {
  const seen = new Set<string>();
  const out: BinAddress[] = [];
  for (const r of rows) {
    const id = String(r.id ?? '').trim();
    const display = String(r.name ?? '').replace(/\s+/g, ' ').trim();
    if (!id || !display || seen.has(id)) continue;
    seen.add(id);
    out.push({ uprn: id, display, postcode: r.postcode?.trim() || postcode });
  }
  return out;
}

function binTypeFor(name: string): BinCollection['bin_type'] {
  if (/food/i.test(name)) return 'food';
  if (/garden/i.test(name)) return 'garden';
  if (/glass/i.test(name)) return 'glass';
  if (/recycl/i.test(name)) return 'recycling';
  if (/general|refuse|residual|rubbish/i.test(name)) return 'general';
  return 'other';
}

/** Shropshire: grey general bin, purple recycling bin (plus blue paper bag), green garden bin. */
function colourFor(type: BinCollection['bin_type']): string {
  switch (type) {
    case 'general': return 'grey';
    case 'recycling': return 'purple';
    case 'garden': return 'green';
    default: return 'unknown';
  }
}

/** A platform timestamp ("2026-12-28T00:00:00+00:00") as a London calendar day. */
function londonDay(stamp: string): string | null {
  const d = new Date(stamp);
  if (Number.isNaN(d.getTime())) return null;
  return londonDateKey(d);
}

export function shropshireServicesToCollections(
  services: ShropshireService[],
  now: Date = new Date(),
): BinCollection[] {
  const today = londonDateKey(now);
  const seen = new Set<string>();
  const out: BinCollection[] = [];
  for (const s of services) {
    const name = (s.serviceName || s.taskTypeName || '').trim();
    const bin_type = binTypeFor(name);
    for (const sch of s.serviceSchedules ?? []) {
      const stamp = sch.currentScheduledDate || sch.originalScheduledDate;
      const date = stamp ? londonDay(stamp) : null;
      if (!date || date < today) continue;
      const key = `${date}:${bin_type}`;
      if (seen.has(key)) continue;
      seen.add(key);
      out.push({
        bin_type,
        date,
        colour: colourFor(bin_type),
        frequency: inferFrequency(s.scheduleDescription ?? ''),
        notes: name || undefined,
      });
    }
  }
  return out.sort((a, b) => a.date.localeCompare(b.date));
}

export const shropshireAdapter: BinAdapter = {
  async lookupAddresses(rawPostcode: string): Promise<BinAddress[]> {
    const postcode = normalisePostcode(rawPostcode);
    const id = await councilId();
    const res = await post<{ data?: ShropshireProperty[] }>('/api/getPropertySearch', {
      councilId: id,
      searchQuery: postcode,
    });
    if (!Array.isArray(res.data)) throw new Error('Shropshire: unexpected property search response');
    return shropshirePropertiesToAddresses(res.data, postcode);
  },

  async getCollections(address: BinAddress): Promise<BinCollection[]> {
    const id = await councilId();
    const res = await post<{ activeServices?: ShropshireService[] }>('/api/getCollectionDays', {
      councilId: id,
      pointId: String(address.uprn),
      pointType: 'PointAddress',
    });
    if (!Array.isArray(res.activeServices)) throw new Error('Shropshire: unexpected collection response');
    return shropshireServicesToCollections(res.activeServices);
  },
};

export { GSS_CODE as SHROPSHIRE_GSS_CODE };
