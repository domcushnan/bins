/**
 * Telford & Wrekin Council bin day adapter.
 * GSS: E06000020
 *
 * The council's "Bin Day Finder" (dac.telford.gov.uk/BinDayFinder) calls two
 * GET endpoints from its own page script. Both return a JSON *string* that
 * itself holds JSON, so the body is decoded twice:
 *
 *   1. /BinDayFinder/Find/PostcodeSearch?postcode={pc}
 *        → { success, errormessage, properties: [{ UPRN, Description, … }] }
 *   2. /BinDayFinder/Find/PropertySearch?uprn={uprn}
 *        → { success, errormessage, bincollections: [{ name, description,
 *            lastDate, nextDate }] }   e.g. nextDate "Thursday 24th December"
 *
 * Dates carry no year; parseUkDate places them relative to today.
 * Containers: red-top bin (general), purple/blue containers (recycling),
 * silver caddy (food), green bin (garden).
 */

import type { BinAdapter } from './base';
import type { BinAddress, BinCollection } from '../types';
import { inferFrequency, normalisePostcode, parseUkDate, safeFetch } from '../parsing';
import { londonDateKey } from '../collection-time';

const GSS_CODE = 'E06000020';
const BASE = 'https://dac.telford.gov.uk/BinDayFinder/Find';
const TAG = 'telford-wrekin';

export interface TelfordProperty {
  UPRN?: string | number;
  Description?: string;
  PrimaryName?: string;
  SecondaryName?: string;
  Street?: string;
  Town?: string;
  PostCode?: string;
}

export interface TelfordBin {
  name?: string;
  description?: string;
  nextDate?: string;
}

interface TelfordResult {
  success?: boolean;
  errormessage?: string;
  properties?: TelfordProperty[];
  bincollections?: TelfordBin[];
}

/** The endpoints return JSON encoded as a JSON string; accept either form. */
export function decodeTelford(body: string): TelfordResult {
  let v: unknown = JSON.parse(body);
  if (typeof v === 'string') v = JSON.parse(v);
  if (!v || typeof v !== 'object') throw new Error('Telford: unexpected response');
  return v as TelfordResult;
}

async function getJson(url: string): Promise<TelfordResult> {
  const res = await safeFetch(url, {
    tag: TAG,
    headers: { 'X-Requested-With': 'XMLHttpRequest', Accept: 'application/json, text/javascript, */*; q=0.01' },
  });
  if (!res) throw new Error('Telford: request failed');
  if (!res.ok) throw new Error(`Telford: HTTP ${res.status}`);
  return decodeTelford(await res.text());
}

export function telfordPropertiesToAddresses(rows: TelfordProperty[], postcode: string): BinAddress[] {
  const seen = new Set<string>();
  const out: BinAddress[] = [];
  for (const p of rows) {
    const uprn = String(p.UPRN ?? '').trim();
    if (!/^\d+$/.test(uprn) || seen.has(uprn)) continue;
    const built = [[p.SecondaryName, p.PrimaryName, p.Street].filter(s => s && String(s).trim()).join(' '), p.Town]
      .filter(Boolean)
      .join(', ');
    const display = (p.Description || built).replace(/\s+/g, ' ').trim();
    if (!display) continue;
    seen.add(uprn);
    out.push({ uprn, display, postcode: p.PostCode?.trim() || postcode });
  }
  return out;
}

function binFor(name: string): { bin_type: BinCollection['bin_type']; colour: string } {
  if (/silver|caddy|food/i.test(name)) return { bin_type: 'food', colour: 'silver' };
  if (/green|garden/i.test(name)) return { bin_type: 'garden', colour: 'green' };
  if (/purple|blue|recycl/i.test(name)) return { bin_type: 'recycling', colour: 'purple' };
  if (/red|general|refuse|residual/i.test(name)) return { bin_type: 'general', colour: 'red' };
  return { bin_type: 'other', colour: 'unknown' };
}

export function telfordBinsToCollections(bins: TelfordBin[], now: Date = new Date()): BinCollection[] {
  const today = londonDateKey(now);
  const seen = new Set<string>();
  const out: BinCollection[] = [];
  for (const b of bins) {
    const name = (b.name ?? '').trim();
    const date = b.nextDate ? parseUkDate(b.nextDate, now) : null;
    if (!date || date < today) continue;
    const { bin_type, colour } = binFor(name);
    const key = `${date}:${bin_type}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({
      bin_type,
      date,
      colour,
      frequency: /every\s+other\s+week/i.test(b.description ?? '') ? 'fortnightly' : inferFrequency(b.description ?? ''),
      notes: name || undefined,
    });
  }
  return out.sort((a, b) => a.date.localeCompare(b.date));
}

export const telfordWrekinAdapter: BinAdapter = {
  async lookupAddresses(rawPostcode: string): Promise<BinAddress[]> {
    const postcode = normalisePostcode(rawPostcode);
    const result = await getJson(`${BASE}/PostcodeSearch?${new URLSearchParams({ postcode })}`);
    // A postcode outside Telford & Wrekin comes back as a soft failure.
    if (result.success === false && /invalid postcode|no (?:address|propert)/i.test(result.errormessage ?? '')) return [];
    if (result.success === false) throw new Error('Telford: address search reported failure');
    if (!Array.isArray(result.properties)) throw new Error('Telford: no property list');
    return telfordPropertiesToAddresses(result.properties, postcode);
  },

  async getCollections(address: BinAddress): Promise<BinCollection[]> {
    const result = await getJson(`${BASE}/PropertySearch?${new URLSearchParams({ uprn: address.uprn })}`);
    if (result.success === false) throw new Error('Telford: collection search reported failure');
    if (!Array.isArray(result.bincollections)) throw new Error('Telford: no collection list');
    return telfordBinsToCollections(result.bincollections);
  },
};

export { GSS_CODE as TELFORD_WREKIN_GSS_CODE };
