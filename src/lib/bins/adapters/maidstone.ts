/**
 * Maidstone Borough Council bin day adapter.
 * GSS: E07000110
 *
 * "Find your bin day" (my.maidstone.gov.uk/service/Find-your-bin-day) is an
 * AchieveForms form whose address subform talks to the collection contractor
 * through the form's own lookups. We call those lookups the way the form does:
 *
 *   1. GET  /authapi/isauthenticated?uri=…&hostname=…   → { "auth-session": sid }
 *   2. POST /apibroker/runLookup?id=5a0032c96c6cf&sid=…  (postcode)
 *        → rows_data: { display, name: UPRN, usrn }; a row with name "0"
 *          ("I cannot find my address") is the form's own fallback option
 *   3. POST /apibroker/runLookup?id=6548f74b2ca41&sid=…  (AddressUPRN)
 *        → rows_data[0].IsCollectable = "Y" | "N"
 *   4. POST /apibroker/runLookup?id=654b7b6478deb&sid=…  (AddressUPRN)
 *        → one wide row with, per service prefix (DomesticResidual,
 *          DomesticRecycling, DomesticFood, GardenWaste, Communal…):
 *          <prefix>_Active ("Y"/"N"), <prefix>_NextCollectionDateMM
 *          (dd/mm/yyyy, already moved for bank holidays), <prefix>_Colour,
 *          <prefix>_AuthorityDescription and <prefix>_Frequency (days)
 *
 * Only the next date per stream is published, so the schedule holds at most
 * one entry per active service.
 */

import type { BinAdapter } from './base';
import type { BinAddress, BinCollection } from '../types';
import { normalisePostcode, parseUkDate, redactUrl, safeFetch, dedupeCollections } from '../parsing';
import {
  acquireFirmstepSession,
  firmstepLookupHeaders,
  firmstepLookupUrl,
  type FirmstepSession,
} from './_firmstep';
import { londonToday } from './_localgov-strict';

const GSS_CODE = 'E07000110';
const BASE = 'https://my.maidstone.gov.uk';
const SERVICE = 'Find-your-bin-day';
const SECTION = 'Lookup';
const ADDRESS_LOOKUP = '5a0032c96c6cf';
const COLLECTABLE_LOOKUP = '6548f74b2ca41';
const SCHEDULE_LOOKUP = '654b7b6478deb';
const TAG = 'maidstone';

type Row = Record<string, unknown>;

/** The scheduled streams we report, with their bin type. */
const STREAMS: Array<[string, BinCollection['bin_type']]> = [
  ['DomesticResidual', 'general'],
  ['DomesticRecycling', 'recycling'],
  ['DomesticFood', 'food'],
  ['GardenWaste', 'garden'],
  ['CommunalResidual', 'general'],
  ['CommunalRecycling', 'recycling'],
  ['CommunalFood', 'food'],
];

function str(v: unknown): string {
  return typeof v === 'string' ? v.trim() : v == null ? '' : String(v).trim();
}

/** Pull rows_data out of a runLookup response; throws on anything unexpected. */
export function rowsFromLookup(text: string): Row[] {
  let json: { integration?: { transformed?: { rows_data?: unknown; error?: unknown } } };
  try {
    json = JSON.parse(text);
  } catch {
    throw new Error('Maidstone bins: lookup returned non-JSON');
  }
  const transformed = json.integration?.transformed;
  if (!transformed || typeof transformed !== 'object') {
    throw new Error('Maidstone bins: lookup response missing data');
  }
  const rows = transformed.rows_data;
  if (rows == null || (Array.isArray(rows) && rows.length === 0)) return [];
  if (typeof rows !== 'object') throw new Error('Maidstone bins: lookup rows malformed');
  return Object.values(rows as Record<string, Row>);
}

export function rowsToAddresses(rows: Row[], postcode: string): BinAddress[] {
  const seen = new Set<string>();
  const out: BinAddress[] = [];
  const tail = new RegExp(`,?\\s*${postcode.replace(/\s+/g, '\\s*')}\\s*$`, 'i');
  for (const r of rows) {
    const uprn = str(r.name);
    if (!/^\d+$/.test(uprn) || uprn === '0' || seen.has(uprn)) continue;
    const display = str(r.display).replace(tail, '');
    if (!display) continue;
    seen.add(uprn);
    out.push({ uprn, display, postcode });
  }
  return out;
}

function frequencyFor(days: string): BinCollection['frequency'] {
  if (days === '7') return 'weekly';
  if (days === '14') return 'fortnightly';
  if (days === '28') return 'monthly';
  return 'unknown';
}

function colourFor(raw: string): string {
  const c = raw.toLowerCase();
  if (!c) return 'unknown';
  if (c.startsWith('black/orange')) return 'black';
  if (c.startsWith('brown')) return 'brown';
  return c.split(/[\s/]/)[0] || 'unknown';
}

/** Turn the wide schedule row into collections, today onwards (London time). */
export function scheduleRowToCollections(row: Row, now: Date = new Date()): BinCollection[] {
  const today = londonToday(now);
  const out: BinCollection[] = [];
  for (const [prefix, bin_type] of STREAMS) {
    if (str(row[`${prefix}_Active`]).toUpperCase() !== 'Y') continue;
    const raw = str(row[`${prefix}_NextCollectionDateMM`]) || str(row[`${prefix}_NextCollectionDate`]);
    if (!raw) continue;
    const date = parseUkDate(raw, now);
    if (!date || date < today) continue;
    const label = str(row[`${prefix}_AuthorityDescription`]) || str(row[`${prefix}_Description`]);
    out.push({
      bin_type,
      date,
      colour: colourFor(str(row[`${prefix}_Colour`])),
      frequency: frequencyFor(str(row[`${prefix}_Frequency`])),
      notes: label || undefined,
    });
  }
  return dedupeCollections(out).sort((a, b) => a.date.localeCompare(b.date));
}

async function openSession(): Promise<FirmstepSession> {
  const session = await acquireFirmstepSession(BASE, SERVICE);
  if (!session) throw new Error('Maidstone bins: could not open a form session');
  return session;
}

async function runLookup(
  session: FirmstepSession,
  lookupId: string,
  fields: Record<string, string>,
): Promise<Row[]> {
  const formValues: Record<string, { value: string }> = {};
  for (const [k, v] of Object.entries(fields)) formValues[k] = { value: v };
  const url = firmstepLookupUrl(BASE, lookupId, session);
  const res = await safeFetch(url, {
    method: 'POST',
    headers: firmstepLookupHeaders(BASE, SERVICE, session),
    body: JSON.stringify({ formValues: { [SECTION]: formValues } }),
    timeoutMs: 30_000,
    tag: TAG,
  });
  if (!res) throw new Error(`Maidstone bins unreachable (${redactUrl(url)})`);
  if (!res.ok) throw new Error(`Maidstone bins HTTP ${res.status} (${redactUrl(url)})`);
  return rowsFromLookup(await res.text());
}

export const maidstoneAdapter: BinAdapter = {
  async lookupAddresses(rawPostcode: string): Promise<BinAddress[]> {
    const postcode = normalisePostcode(rawPostcode);
    const session = await openSession();
    const rows = await runLookup(session, ADDRESS_LOOKUP, { postcode });
    return rowsToAddresses(rows, postcode);
  },

  async getCollections(address: BinAddress): Promise<BinCollection[]> {
    const uprn = str(address.uprn);
    if (!/^\d+$/.test(uprn)) throw new Error('Maidstone bins: invalid UPRN');
    const session = await openSession();
    const status = await runLookup(session, COLLECTABLE_LOOKUP, { AddressUPRN: uprn });
    if (str(status[0]?.IsCollectable).toUpperCase() !== 'Y') return [];
    const rows = await runLookup(session, SCHEDULE_LOOKUP, { AddressUPRN: uprn, IsCollectable: 'Y' });
    if (!rows.length) throw new Error('Maidstone bins: schedule lookup returned no property');
    return scheduleRowToCollections(rows[0]);
  },
};

export { GSS_CODE as MAIDSTONE_GSS_CODE };
