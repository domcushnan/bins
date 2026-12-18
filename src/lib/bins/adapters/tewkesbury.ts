/**
 * Tewkesbury Borough Council bin day adapter.
 * GSS: E07000083
 *
 * The council's waste page (tewkesbury.gov.uk/services/waste-and-recycling)
 * calls a small JSON API on api-2.tewkesbury.gov.uk:
 *
 *   lookupAddresses
 *     GET /incab/properties/<postcode>/lookup
 *       → { status, body: [{ uprn, fullAddress, propertyPostcode, propertyNumber }] }
 *
 *   getCollections
 *     GET /incab/rounds/<uprn>/next-collection
 *       → { refuse, recycling, food, garden? }, each
 *         { nextCollectionDate: ISO timestamp, formattedNextCollectionDate,
 *           roundInformation, narrowAccessRound }
 *
 * Garden is only present for subscribed properties. The API gives one next
 * date per stream.
 */

import type { BinAdapter } from './base';
import type { BinAddress, BinCollection } from '../types';
import { assertNotBlocked, dedupeCollections, normalisePostcode, redactUrl, safeFetch } from '../parsing';
import { londonToday } from './_localgov-strict';

export const TEWKESBURY_GSS_CODE = 'E07000083';
const API = 'https://api-2.tewkesbury.gov.uk/incab';
const NAME = 'Tewkesbury';

interface TewkesburyProperty {
  uprn?: string | number | null;
  fullAddress?: string | null;
  propertyPostcode?: string | null;
}

interface TewkesburyStream {
  nextCollectionDate?: string | null;
  formattedNextCollectionDate?: string | null;
  roundInformation?: string | null;
}

const STREAMS: ReadonlyArray<readonly [string, BinCollection['bin_type'], string, string]> = [
  ['refuse', 'general', 'green', 'Green refuse bin'],
  ['recycling', 'recycling', 'blue', 'Blue recycling bin'],
  ['food', 'food', 'green', 'Food waste caddy'],
  ['garden', 'garden', 'brown', 'Brown garden waste bin'],
];

// ── Parsing (exported for tests) ──────────────────────────────────────────────

export function parseTewkesburyAddresses(json: unknown, postcode: string): BinAddress[] {
  const body = (json as { body?: unknown } | null)?.body;
  if (!Array.isArray(body)) throw new Error(`${NAME}: unexpected address lookup response`);
  const out: BinAddress[] = [];
  const seen = new Set<string>();
  for (const p of body as TewkesburyProperty[]) {
    const uprn = String(p.uprn ?? '').trim();
    const display = String(p.fullAddress ?? '').replace(/\s+/g, ' ').trim();
    if (!/^\d+$/.test(uprn) || !display || seen.has(uprn)) continue;
    seen.add(uprn);
    out.push({ uprn, display, postcode: (p.propertyPostcode ?? '').trim() || postcode });
  }
  return out;
}

/** London calendar date of an ISO timestamp (the API sends local midnight-ish UTC). */
function londonDate(iso: string): string | null {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  return londonToday(d);
}

export function parseTewkesburyCollections(json: unknown, now: Date = new Date()): BinCollection[] {
  if (!json || typeof json !== 'object' || Array.isArray(json)) {
    throw new Error(`${NAME}: unexpected collections response`);
  }
  const data = json as Record<string, TewkesburyStream | null | undefined>;
  if (!STREAMS.some(([key]) => key in data)) throw new Error(`${NAME}: unexpected collections response`);
  const today = londonToday(now);
  const out: BinCollection[] = [];
  for (const [key, bin_type, colour, notes] of STREAMS) {
    const s = data[key];
    if (!s?.nextCollectionDate) continue;
    const date = londonDate(s.nextCollectionDate);
    if (!date || date < today) continue;
    out.push({ bin_type, date, colour, frequency: 'unknown', notes });
  }
  return dedupeCollections(out).sort((a, b) => a.date.localeCompare(b.date));
}

async function getJson(url: string, what: string): Promise<unknown> {
  const res = await safeFetch(url, { headers: { Accept: 'application/json' }, tag: NAME });
  const body = res ? await res.text() : null;
  assertNotBlocked(res, body, NAME);
  if (!res!.ok) throw new Error(`${NAME}: ${what} HTTP ${res!.status} (${redactUrl(url)})`);
  try {
    return JSON.parse(body ?? '');
  } catch {
    throw new Error(`${NAME}: ${what} returned an unexpected response`);
  }
}

export const tewkesburyAdapter: BinAdapter = {
  async lookupAddresses(rawPostcode: string): Promise<BinAddress[]> {
    const postcode = normalisePostcode(rawPostcode);
    const json = await getJson(`${API}/properties/${encodeURIComponent(postcode)}/lookup`, 'address lookup');
    return parseTewkesburyAddresses(json, postcode);
  },

  async getCollections(address: BinAddress): Promise<BinCollection[]> {
    const uprn = String(address.uprn).trim();
    if (!/^\d+$/.test(uprn)) throw new Error(`${NAME}: invalid UPRN`);
    const json = await getJson(`${API}/rounds/${uprn}/next-collection`, 'collections');
    return parseTewkesburyCollections(json);
  },
};
