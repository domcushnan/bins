/**
 * North Northamptonshire Council bin day adapter.
 * GSS: E06000061
 *
 * The council's "Bin collection day" page (northnorthants.gov.uk/bins/bin-collection-day)
 * is a Next.js app whose bin checker calls two public JSON endpoints on the
 * council's CMS host. No session or token is needed:
 *
 *   1. GET /bin-collection-search/premiselist/{postcode}
 *        → { recordCount, data: [{ UPRN, Address, ... }] }
 *   2. GET /bin-collection-search/calendarevents/{uprn}/{from}/{to}
 *        → [{ title, start: "/Date(<ms>)/", color, complete }]
 *
 * The events carry a display colour, but it is a calendar default (mostly
 * grey) rather than the bin's colour, and bins differ between the former
 * district areas, so we leave colour unknown.
 *
 * Event timestamps are 23:59:59 UTC on the collection day; the council's own
 * page reads the UTC calendar date, and so do we.
 */

import type { BinAdapter } from './base';
import type { BinAddress, BinCollection } from '../types';
import { dedupeCollections, inferBinType, normalisePostcode, safeFetch } from '../parsing';

const GSS_CODE = 'E06000061';
const BASE = 'https://cms.northnorthants.gov.uk/bin-collection-search';
const TAG = 'north-northamptonshire';
const HORIZON_DAYS = 70;
const DAY_MS = 24 * 60 * 60 * 1000;

export interface NorthNorthantsPremises {
  UPRN?: string | number | null;
  Address?: string | null;
}

export interface NorthNorthantsEvent {
  title?: string | null;
  start?: string | null;
  color?: string | null;
  complete?: boolean | null;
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
  if (!res) throw new Error(`North Northamptonshire: request to ${new URL(url).host} failed`);
  if (!res.ok) throw new Error(`North Northamptonshire HTTP ${res.status}`);
  try {
    return (await res.json()) as T;
  } catch {
    throw new Error('North Northamptonshire: unexpected response (not JSON)');
  }
}

export function premisesToAddresses(rows: NorthNorthantsPremises[], postcode: string): BinAddress[] {
  const out: BinAddress[] = [];
  const seen = new Set<string>();
  for (const r of rows) {
    const uprn = r.UPRN === undefined || r.UPRN === null ? '' : String(r.UPRN).trim();
    if (!/^\d+$/.test(uprn) || seen.has(uprn)) continue;
    seen.add(uprn);
    out.push({ uprn, display: (r.Address ?? '').replace(/\s+/g, ' ').trim(), postcode });
  }
  return out;
}

/** "/Date(1797551999000)/" → "2026-12-18" (UTC calendar date). */
export function parseDotNetDate(raw: string | null | undefined): string | null {
  const m = /\/Date\((-?\d+)(?:[+-]\d{4})?\)\//.exec(raw ?? '');
  if (!m) return null;
  const d = new Date(Number(m[1]));
  return Number.isNaN(d.getTime()) ? null : d.toISOString().slice(0, 10);
}

function binTypeFor(title: string): BinCollection['bin_type'] {
  if (/offensive|clinical|hygiene/i.test(title)) return 'clinical';
  if (/refuse|authori[sz]ed\s+bin/i.test(title)) return 'general';
  return inferBinType(title);
}

/** "Empty KBC Bin Recycling 240l ( x2 )" → "Recycling 240l (x2)". */
function tidyTitle(title: string): string {
  return title
    .replace(/^\s*Empty\s+/i, '')
    .replace(/^(?:[A-Z]{2,4}\s+)?Bin\s+/, '')
    .replace(/\(\s*/g, '(')
    .replace(/\s*\)/g, ')')
    .replace(/\s+/g, ' ')
    .trim();
}

export function eventsToCollections(events: NorthNorthantsEvent[], now: Date = new Date()): BinCollection[] {
  const today = londonToday(now);
  const out: BinCollection[] = [];
  for (const ev of events) {
    const date = parseDotNetDate(ev.start);
    if (!date || date < today) continue;
    const title = (ev.title ?? '').trim();
    const bin_type = binTypeFor(title);
    out.push({
      bin_type,
      date,
      colour: 'unknown',
      frequency: 'unknown',
      notes: title ? tidyTitle(title) : undefined,
    });
  }
  return dedupeCollections(out).sort((a, b) => a.date.localeCompare(b.date));
}

export const northNorthamptonshireAdapter: BinAdapter = {
  async lookupAddresses(rawPostcode: string): Promise<BinAddress[]> {
    const postcode = normalisePostcode(rawPostcode);
    const json = await getJson<{ data?: NorthNorthantsPremises[] }>(
      `${BASE}/premiselist/${encodeURIComponent(postcode)}`,
    );
    if (!json || !Array.isArray(json.data)) {
      throw new Error('North Northamptonshire: unexpected address response');
    }
    return premisesToAddresses(json.data, postcode);
  },

  async getCollections(address: BinAddress): Promise<BinCollection[]> {
    const uprn = String(address.uprn).trim();
    if (!/^\d+$/.test(uprn)) throw new Error('North Northamptonshire: invalid UPRN');
    const now = new Date();
    const from = londonToday(now);
    const to = new Date(Date.parse(`${from}T00:00:00Z`) + HORIZON_DAYS * DAY_MS).toISOString().slice(0, 10);
    const events = await getJson<NorthNorthantsEvent[]>(`${BASE}/calendarevents/${uprn}/${from}/${to}`);
    if (!Array.isArray(events)) throw new Error('North Northamptonshire: unexpected calendar response');
    return eventsToCollections(events, now);
  },
};

export { GSS_CODE as NORTH_NORTHAMPTONSHIRE_GSS_CODE };
