/**
 * Elmbridge Borough Council bin day adapter.
 * GSS: E07000207
 *
 * "Your bin collection days and calendar" is an AchieveForms (Firmstep) form
 * on elmbridge-self.achieveservice.com. We call the form's own lookups the
 * way its page does:
 *
 *   1. GET  /authapi/isauthenticated?uri=…&hostname=…    → { "auth-session": sid }
 *   2. POST /apibroker/runLookup?id=69d619f23f9fa&sid=…
 *        section "Your address" (lu_postcode, postcodecheck)
 *        → rows_data: { "0": { display, name: UPRN, UPRN, postcode, … }, … }
 *   3. POST /apibroker/runLookup?id=663b557cdaece&sid=…
 *        section "Bin collection information for your address" (UPRN)
 *        → rows_data: { "0": { Date: "dd/mm/yyyy 00:00:00",
 *                              Service1: "Domestic Recycling Collection Service",
 *                              Service2: "Food Waste Collection Service", … }, … }
 *
 * Lookup ids, section and field names come from the form definition the page
 * loads. Each row is one collection day listing every service due that day.
 */

import type { BinAdapter } from './base';
import type { BinAddress, BinCollection } from '../types';
import { normalisePostcode, parseUkDate, redactUrl, safeFetch } from '../parsing';
import {
  acquireFirmstepSession,
  firmstepLookupHeaders,
  firmstepLookupUrl,
  type FirmstepSession,
} from './_firmstep';
import { londonToday } from './_localgov-strict';

const GSS_CODE = 'E07000207';
const BASE = 'https://elmbridge-self.achieveservice.com';
const SERVICE = 'Your_bin_collection_days';
const ADDRESS_SECTION = 'Your address';
const SCHEDULE_SECTION = 'Bin collection information for your address';
const ADDRESS_LOOKUP = '69d619f23f9fa';
const SCHEDULE_LOOKUP = '663b557cdaece';
const TAG = 'elmbridge';

type Row = Record<string, unknown>;

function str(v: unknown): string {
  return typeof v === 'string' ? v.trim() : v == null ? '' : String(v).trim();
}

/** Pull rows_data out of a runLookup response; throws on anything unexpected. */
export function rowsFromLookup(text: string): Row[] {
  let json: { status?: string; integration?: { transformed?: { rows_data?: unknown } } };
  try {
    json = JSON.parse(text);
  } catch {
    throw new Error('Elmbridge bins: lookup returned non-JSON');
  }
  if (json.status === 'error') throw new Error('Elmbridge bins: lookup failed');
  const transformed = json.integration?.transformed;
  if (!transformed || typeof transformed !== 'object') {
    throw new Error('Elmbridge bins: lookup response missing data');
  }
  const rows = transformed.rows_data;
  if (rows == null || (Array.isArray(rows) && rows.length === 0)) return [];
  if (typeof rows !== 'object') throw new Error('Elmbridge bins: lookup rows malformed');
  return Object.values(rows as Record<string, Row>);
}

export function rowsToAddresses(rows: Row[], postcode: string): BinAddress[] {
  const seen = new Set<string>();
  const out: BinAddress[] = [];
  const tail = new RegExp(`,?\\s*${postcode.replace(/\s+/g, '\\s*')}\\s*$`, 'i');
  for (const r of rows) {
    const uprn = str(r.UPRN) || str(r.name);
    if (!/^\d+$/.test(uprn) || seen.has(uprn)) continue;
    const display = str(r.display).replace(tail, '');
    if (!display) continue;
    seen.add(uprn);
    out.push({ uprn, display, postcode: str(r.postcode) || postcode });
  }
  return out;
}

function binTypeFor(service: string): BinCollection['bin_type'] {
  if (/food/i.test(service)) return 'food';
  if (/garden/i.test(service)) return 'garden';
  if (/recycl/i.test(service)) return 'recycling';
  if (/textile|weee|electrical|batter/i.test(service)) return 'other';
  if (/domestic waste|refuse|rubbish|residual|general/i.test(service)) return 'general';
  return 'other';
}

function labelFor(service: string): string {
  return service.replace(/\s+collection service$/i, '').trim() || service;
}

/** Turn the schedule rows into upcoming collections (London time). */
export function rowsToCollections(rows: Row[], now: Date = new Date()): BinCollection[] {
  const today = londonToday(now);
  const seen = new Set<string>();
  const out: BinCollection[] = [];
  for (const row of rows) {
    const date = parseUkDate(str(row.Date), now);
    if (!date || date < today) continue;
    const services = Object.keys(row)
      .filter(k => /^Service\d+$/.test(k))
      .sort((a, b) => Number(a.slice(7)) - Number(b.slice(7)))
      .map(k => str(row[k]))
      .filter(Boolean);
    for (const service of services) {
      const key = `${date}:${service.toLowerCase()}`;
      if (seen.has(key)) continue;
      seen.add(key);
      const bin_type = binTypeFor(service);
      out.push({
        bin_type,
        date,
        colour: 'unknown',
        frequency: bin_type === 'food' ? 'weekly' : 'unknown',
        notes: labelFor(service),
      });
    }
  }
  return out.sort((a, b) => a.date.localeCompare(b.date));
}

async function openSession(): Promise<FirmstepSession> {
  const session = await acquireFirmstepSession(BASE, SERVICE);
  if (!session) throw new Error('Elmbridge bins: could not open a form session');
  return session;
}

async function runLookup(
  session: FirmstepSession,
  lookupId: string,
  section: string,
  fields: Record<string, string>,
): Promise<Row[]> {
  const formValues: Record<string, { value: string }> = {};
  for (const [k, v] of Object.entries(fields)) formValues[k] = { value: v };
  const url = firmstepLookupUrl(BASE, lookupId, session);
  const res = await safeFetch(url, {
    method: 'POST',
    headers: firmstepLookupHeaders(BASE, SERVICE, session),
    body: JSON.stringify({ formValues: { [section]: formValues } }),
    timeoutMs: 30_000,
    tag: TAG,
  });
  if (!res) throw new Error(`Elmbridge bins unreachable (${redactUrl(url)})`);
  if (!res.ok) throw new Error(`Elmbridge bins HTTP ${res.status} (${redactUrl(url)})`);
  return rowsFromLookup(await res.text());
}

export const elmbridgeAdapter: BinAdapter = {
  async lookupAddresses(rawPostcode: string): Promise<BinAddress[]> {
    const postcode = normalisePostcode(rawPostcode);
    const session = await openSession();
    const rows = await runLookup(session, ADDRESS_LOOKUP, ADDRESS_SECTION, {
      lu_postcode: postcode,
      postcodecheck: 'true',
    });
    return rowsToAddresses(rows, postcode);
  },

  async getCollections(address: BinAddress): Promise<BinCollection[]> {
    const uprn = str(address.uprn);
    if (!/^\d+$/.test(uprn)) throw new Error('Elmbridge bins: invalid UPRN');
    const session = await openSession();
    const rows = await runLookup(session, SCHEDULE_LOOKUP, SCHEDULE_SECTION, { UPRN: uprn });
    return rowsToCollections(rows);
  },
};

export { GSS_CODE as ELMBRIDGE_GSS_CODE };
