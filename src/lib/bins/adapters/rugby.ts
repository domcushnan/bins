/**
 * Rugby Borough Council bin day adapter.
 * GSS: E07000220
 *
 * The council's "check your next bin day" page embeds a Cloud 9 Technologies
 * widget (client id "rugby") that calls a public JSON API:
 *
 *   1. GET apps.cloud9technologies.com/rugby/citizenmobile/webapi/addresses?postcode=<pc>
 *      → { addresses: [{ uprn, fullAddress, postcode, ... }] }
 *   2. GET .../webapi/wastecollections/<UPRN>
 *      → { wasteCollectionDates: { containerNCollectionDetails: { containerDescription,
 *          collectionDate, dateChanged, dateChangeReason } | null } }
 *
 * The API gives the next collection for each container.
 */

import type { BinAdapter } from './base';
import type { BinAddress, BinCollection } from '../types';
import {
  assertNotBlocked,
  dedupeCollections,
  inferBinType,
  inferColour,
  normalisePostcode,
  redactUrl,
  safeFetch,
} from '../parsing';

const API = 'https://apps.cloud9technologies.com/rugby/citizenmobile/webapi';
const TAG = 'Rugby';

interface RugbyAddress {
  uprn?: string | number;
  fullAddress?: string;
  postcode?: string;
}

export interface RugbyContainer {
  containerDescription?: string;
  collectionDate?: string | null;
  dateChanged?: boolean;
  dateChangeReason?: string;
}

function londonToday(now: Date): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Europe/London', year: 'numeric', month: '2-digit', day: '2-digit',
  }).format(now);
}

export function parseRugbyAddresses(data: unknown, postcode: string): BinAddress[] {
  const list = (data as { addresses?: unknown })?.addresses;
  if (list === null || list === undefined) return [];
  if (!Array.isArray(list)) throw new Error(`${TAG}: unexpected address response`);
  const out: BinAddress[] = [];
  const seen = new Set<string>();
  for (const a of list as RugbyAddress[]) {
    const uprn = String(a?.uprn ?? '').trim();
    const display = String(a?.fullAddress ?? '').trim();
    if (!/^\d+$/.test(uprn) || !display || seen.has(uprn)) continue;
    seen.add(uprn);
    out.push({ uprn, display, postcode: a.postcode?.trim() || postcode });
  }
  return out;
}

const RUGBY_TYPES: ReadonlyArray<readonly [RegExp, BinCollection['bin_type']]> = [
  [/food/i, 'food'],
  [/garden|brown/i, 'garden'],
  [/recycl|blue/i, 'recycling'],
  [/refuse|black|rubbish/i, 'general'],
];

function classify(desc: string): BinCollection['bin_type'] {
  for (const [re, type] of RUGBY_TYPES) if (re.test(desc)) return type;
  return inferBinType(desc);
}

/** Map the per-container details to upcoming collections. */
export function parseRugbyCollections(data: unknown, now: Date = new Date()): BinCollection[] {
  const dates = (data as { wasteCollectionDates?: Record<string, unknown> })?.wasteCollectionDates;
  if (!dates || typeof dates !== 'object') throw new Error(`${TAG}: unexpected collections response`);
  const today = londonToday(now);
  const out: BinCollection[] = [];
  for (const [key, value] of Object.entries(dates)) {
    if (!/^container\d+CollectionDetails$/.test(key) || !value || typeof value !== 'object') continue;
    const c = value as RugbyContainer;
    const desc = String(c.containerDescription ?? '').trim();
    const date = /^(\d{4}-\d{2}-\d{2})/.exec(String(c.collectionDate ?? ''))?.[1];
    if (!desc || !date || date < today) continue;
    const reason = c.dateChanged && c.dateChangeReason ? ` (changed: ${c.dateChangeReason.trim()})` : '';
    out.push({
      bin_type: classify(desc),
      date,
      colour: /caddy/i.test(desc) ? 'unknown' : inferColour(desc),
      frequency: 'unknown',
      notes: `${desc}${reason}`,
    });
  }
  return dedupeCollections(out).sort((a, b) => a.date.localeCompare(b.date));
}

async function getJson(url: string, blockCheck: boolean): Promise<unknown> {
  const res = await safeFetch(url, { tag: 'rugby', headers: { Accept: 'application/json' } });
  const body = res ? await res.text() : null;
  if (blockCheck) assertNotBlocked(res, body, TAG);
  if (!res || !res.ok) {
    throw new Error(`${TAG}: request failed (HTTP ${res?.status ?? 'no answer'}) at ${redactUrl(url)}`);
  }
  try {
    return JSON.parse(body ?? '');
  } catch {
    throw new Error(`${TAG}: response was not JSON at ${redactUrl(url)}`);
  }
}

export const rugbyAdapter: BinAdapter = {
  async lookupAddresses(postcode: string): Promise<BinAddress[]> {
    const pc = normalisePostcode(postcode);
    const data = await getJson(`${API}/addresses?postcode=${encodeURIComponent(pc)}`, true);
    return parseRugbyAddresses(data, pc);
  },

  async getCollections(address: BinAddress): Promise<BinCollection[]> {
    if (!/^\d+$/.test(address.uprn)) throw new Error(`${TAG}: invalid UPRN`);
    const data = await getJson(`${API}/wastecollections/${address.uprn}`, false);
    return parseRugbyCollections(data);
  },
};
