/**
 * Surrey Heath Borough Council bin day adapter.
 * GSS: E07000214
 *
 * Surrey Heath's bins pages send residents to Joint Waste Solutions, whose
 * "check my collection day" page points Surrey Heath residents to the
 * council's Surrey Heath Hub (surreyheath.hub.xmap.cloud). The hub is a
 * small JSON-driven app:
 *
 *   1. GET surreyheath.hub.xmap.cloud/councils/by-host/<host>.json
 *        → hub config; its api_key is the address-search URL template
 *          ("https://search.xmap.cloud/<id>/addressbase/[searchInput]")
 *   2. GET that template with the postcode
 *        → { data: [{ uprn, postal_address, postcode, … }] }
 *   3. GET api.hub.xmap.cloud/surreyheath/waste/collection/<uprn>
 *        → { data: [{ waste_next_collection_type: "Recycling (Green Bin)
 *          collection", waste_next_collection_date: "DD/MM/YYYY", … }] }
 *
 * The hub publishes the next collection date for each stream. Past dates
 * (London time) are dropped. The council's other route is a Whitespace
 * portal, which is not used.
 */

import type { BinAdapter } from './base';
import type { BinAddress, BinCollection } from '../types';
import {
  assertNotBlocked,
  dedupeCollections,
  inferBinType,
  inferColour,
  normalisePostcode,
  safeFetch,
} from '../parsing';
import { londonToday } from './_localgov-strict';

const GSS_CODE = 'E07000214';
const HUB_HOST = 'surreyheath.hub.xmap.cloud';
const CONFIG_URL = `https://${HUB_HOST}/councils/by-host/${HUB_HOST}.json`;
const SEARCH_PREFIX = 'https://search.xmap.cloud/';
const WASTE_URL = 'https://api.hub.xmap.cloud/surreyheath/waste/collection/';
const TAG = 'Surrey Heath';

// ── Parsing ──────────────────────────────────────────────────────────────────

/** The address-search template from the hub config, if it points where we expect. */
export function searchTemplateFromConfig(config: unknown): string | null {
  const tpl = (config as { api_key?: unknown } | null)?.api_key;
  if (typeof tpl !== 'string' || !tpl.startsWith(SEARCH_PREFIX) || !tpl.includes('[searchInput]')) {
    return null;
  }
  return tpl;
}

interface HubAddress {
  uprn?: unknown;
  postal_address?: unknown;
  postcode?: unknown;
}

function addressRows(body: unknown): HubAddress[] {
  const data = (body as { data?: unknown } | null)?.data;
  if (Array.isArray(data)) return data as HubAddress[];
  const lpi = (data as { lpi?: unknown } | null)?.lpi;
  return Array.isArray(lpi) ? (lpi as HubAddress[]) : [];
}

export function parseSurreyHeathAddresses(body: unknown, postcode: string): BinAddress[] {
  const out: BinAddress[] = [];
  const seen = new Set<string>();
  for (const row of addressRows(body)) {
    const uprn = String(row.uprn ?? '').trim();
    const display = typeof row.postal_address === 'string' ? row.postal_address.replace(/\s+/g, ' ').trim() : '';
    if (!/^\d+$/.test(uprn) || !display || seen.has(uprn)) continue;
    seen.add(uprn);
    out.push({
      uprn,
      display,
      postcode: typeof row.postcode === 'string' && row.postcode.trim() ? normalisePostcode(row.postcode) : postcode,
    });
  }
  return out;
}

interface HubWaste {
  waste_next_collection_type?: unknown;
  waste_next_collection_date?: unknown;
}

/** "Recycling (Green Bin) collection" → "Recycling (Green Bin)". */
function streamName(raw: string): string {
  return raw.replace(/\s+/g, ' ').replace(/\s*collection\s*$/i, '').trim();
}

export function parseSurreyHeathCollections(body: unknown, now: Date = new Date()): BinCollection[] {
  const data = (body as { data?: unknown } | null)?.data;
  const rows: HubWaste[] = Array.isArray(data) ? data : data && typeof data === 'object' ? [data as HubWaste] : [];
  const today = londonToday(now);
  const out: BinCollection[] = [];
  for (const row of rows) {
    const type = typeof row.waste_next_collection_type === 'string' ? streamName(row.waste_next_collection_type) : '';
    const raw = typeof row.waste_next_collection_date === 'string' ? row.waste_next_collection_date.trim() : '';
    const m = raw.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
    if (!type || !m) continue;
    const date = `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`;
    if (date < today) continue;
    const bracket = type.match(/\(([^)]*)\)/)?.[1] ?? type;
    out.push({
      bin_type: inferBinType(type),
      date,
      colour: inferColour(bracket.replace(/\b(bin|caddy|box|sack)\b/gi, '').trim() || bracket),
      frequency: 'unknown',
      notes: type,
    });
  }
  return dedupeCollections(out).sort(
    (a, b) => a.date.localeCompare(b.date) || a.bin_type.localeCompare(b.bin_type),
  );
}

// ── HTTP ─────────────────────────────────────────────────────────────────────

async function getJson(url: string, allow404 = false): Promise<unknown | null> {
  const res = await safeFetch(url, { tag: TAG, headers: { Accept: 'application/json' } });
  const text = res ? await res.text().catch(() => '') : null;
  assertNotBlocked(res, text, TAG);
  if (allow404 && res!.status === 404) return null;
  if (!res!.ok) throw new Error(`${TAG}: HTTP ${res!.status}`);
  try {
    return JSON.parse(text ?? '');
  } catch {
    throw new Error(`${TAG}: unexpected response`);
  }
}

export const surreyHeathAdapter: BinAdapter = {
  async lookupAddresses(rawPostcode: string): Promise<BinAddress[]> {
    const postcode = normalisePostcode(rawPostcode);
    const template = searchTemplateFromConfig(await getJson(CONFIG_URL));
    if (!template) throw new Error(`${TAG}: address search is not configured`);
    const body = await getJson(template.replace('[searchInput]', encodeURIComponent(postcode)), true);
    if (body === null) return [];
    if (!body || typeof body !== 'object' || !('data' in body)) {
      throw new Error(`${TAG}: unexpected address response`);
    }
    return parseSurreyHeathAddresses(body, postcode);
  },

  async getCollections(address: BinAddress): Promise<BinCollection[]> {
    const uprn = String(address.uprn).trim();
    if (!/^\d+$/.test(uprn)) throw new Error(`${TAG}: invalid UPRN`);
    const body = await getJson(`${WASTE_URL}${uprn}`, true);
    if (body === null) return [];
    return parseSurreyHeathCollections(body);
  },
};

export { GSS_CODE as SURREY_HEATH_GSS_CODE };
