/**
 * Thurrock Council bin day adapter.
 * GSS: E06000034
 *
 * thurrock.gov.uk's "Houses only collection schedule" links to an
 * AchieveService (Firmstep/Granicus) form on services.thurrock.gov.uk, which
 * fronts the council's Bartec system through apibroker lookups:
 *
 *   1. GET  /authapi/isauthenticated?uri=…              → { "auth-session": sid }
 *   2. POST /apibroker/runLookup?id=67f50a0b2b240&sid=…  (postcode_search)
 *        → rows_data: { "0": { uprn, display, postcode, … }, … }
 *   3. POST /apibroker/runLookup?id=5f68c66dcc8f6&sid=…  (Bartec auth)
 *        → rows_data: { "0": { AuthenticateResponse } }
 *   4. POST /apibroker/runLookup?id=6836e0d463cd2&sid=…
 *        (AuthenticateResponse, LookupUPRN, MinLimitDate, MaxLimitDate)
 *        → rows_data: { "0": { Name, ScheduledStart: "YYYY-MM-DDTHH:mm:ss" }, … }
 *
 * Lookup ids and field names come from the form definition the page loads.
 */

import type { BinAdapter } from './base';
import type { BinAddress, BinCollection } from '../types';
import { normalisePostcode } from '../parsing';
import {
  acquireFirmstepSession,
  firmstepLookupHeaders,
  firmstepLookupUrl,
  type FirmstepSession,
} from './_firmstep';

const GSS_CODE = 'E06000034';
const BASE_URL = 'https://services.thurrock.gov.uk';
const SERVICE_NAME = 'Waste_and_recycling_bin_collection_schedule';
const SERVICE_PATH = '/en/service/';
const SECTION = 'Section 1';
const LOOKUP_ADDRESSES = '67f50a0b2b240';
const LOOKUP_AUTH = '5f68c66dcc8f6';
const LOOKUP_BINS = '6836e0d463cd2';
const HORIZON_DAYS = 60;
const DAY_MS = 24 * 60 * 60 * 1000;
const TIMEOUT_MS = 30_000;

export interface ThurrockAddressRow {
  uprn?: string | number | null;
  display?: string | null;
  postcode?: string | null;
}

export interface ThurrockBinRow {
  Name?: string | null;
  ScheduledStart?: string | null;
}

function londonToday(now: Date): string {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Europe/London', year: 'numeric', month: '2-digit', day: '2-digit',
  }).formatToParts(now);
  const get = (t: string) => parts.find(p => p.type === t)?.value ?? '';
  return `${get('year')}-${get('month')}-${get('day')}`;
}

async function openSession(): Promise<FirmstepSession> {
  const session = await acquireFirmstepSession(BASE_URL, SERVICE_NAME, SERVICE_PATH);
  if (!session) throw new Error('Thurrock: could not start a form session');
  return session;
}

/** Run one apibroker lookup and return its rows as an array. */
async function runLookup<T>(
  session: FirmstepSession,
  lookupId: string,
  values: Record<string, string>,
): Promise<T[]> {
  const formValues = {
    [SECTION]: Object.fromEntries(Object.entries(values).map(([k, v]) => [k, { value: v }])),
  };
  let res: Response;
  try {
    res = await fetch(firmstepLookupUrl(BASE_URL, lookupId, session), {
      method: 'POST',
      headers: firmstepLookupHeaders(BASE_URL, SERVICE_NAME, session, SERVICE_PATH),
      body: JSON.stringify({ formValues }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch {
    throw new Error('Thurrock: lookup request failed');
  }
  if (!res.ok) throw new Error(`Thurrock lookup HTTP ${res.status}`);
  let json: { integration?: { transformed?: { rows_data?: unknown } } };
  try {
    json = await res.json();
  } catch {
    throw new Error('Thurrock: unexpected lookup response (not JSON)');
  }
  const transformed = json?.integration?.transformed;
  if (!transformed) throw new Error('Thurrock: unexpected lookup response');
  const rows = transformed.rows_data;
  if (Array.isArray(rows)) return rows as T[];
  if (rows && typeof rows === 'object') return Object.values(rows) as T[];
  return [];
}

export function rowsToAddresses(rows: ThurrockAddressRow[], postcode: string): BinAddress[] {
  const out: BinAddress[] = [];
  const seen = new Set<string>();
  for (const r of rows) {
    const uprn = r.uprn === undefined || r.uprn === null ? '' : String(r.uprn).trim();
    if (!/^\d+$/.test(uprn) || seen.has(uprn)) continue;
    seen.add(uprn);
    out.push({
      uprn,
      display: (r.display ?? '').replace(/\s+/g, ' ').trim(),
      postcode: r.postcode ? normalisePostcode(r.postcode) : postcode,
    });
  }
  return out;
}

interface BinKind {
  bin_type: BinCollection['bin_type'];
  colour: string;
  label: string;
}

/** Bartec job names → what the council's form calls them. */
export function classifyBartecName(name: string): BinKind {
  const n = name.toLowerCase();
  if (/food/.test(n)) return { bin_type: 'food', colour: 'green', label: 'Green food bin' };
  if (/compost|garden/.test(n)) return { bin_type: 'garden', colour: 'brown', label: 'Brown bin - garden' };
  if (/recycling\s+bags?/.test(n)) return { bin_type: 'recycling', colour: 'blue', label: 'Blue bag - recycling' };
  if (/refuse\s+bags?/.test(n)) return { bin_type: 'general', colour: 'black', label: 'Black bag - non recyclable' };
  if (/recycl/.test(n)) {
    return /1100/.test(n)
      ? { bin_type: 'recycling', colour: 'blue', label: 'Blue lid euro bin - recycling' }
      : { bin_type: 'recycling', colour: 'blue', label: 'Blue bin - recycling' };
  }
  if (/refuse/.test(n)) {
    return /1100/.test(n)
      ? { bin_type: 'general', colour: 'black', label: 'Black lid euro bin - non recyclable' }
      : { bin_type: 'general', colour: 'grey', label: 'Green/grey bin - non recyclable' };
  }
  return { bin_type: 'other', colour: 'unknown', label: name.trim() };
}

export function rowsToCollections(rows: ThurrockBinRow[], now: Date = new Date()): BinCollection[] {
  const today = londonToday(now);
  const seen = new Set<string>();
  const out: BinCollection[] = [];
  for (const r of rows) {
    const date = (r.ScheduledStart ?? '').trim().slice(0, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || date < today) continue;
    const kind = classifyBartecName(r.Name ?? '');
    const key = `${date}:${kind.label}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({
      bin_type: kind.bin_type,
      date,
      colour: kind.colour,
      frequency: 'unknown',
      notes: kind.label || undefined,
    });
  }
  return out.sort((a, b) => a.date.localeCompare(b.date));
}

export const thurrockAdapter: BinAdapter = {
  async lookupAddresses(rawPostcode: string): Promise<BinAddress[]> {
    const postcode = normalisePostcode(rawPostcode);
    const session = await openSession();
    const rows = await runLookup<ThurrockAddressRow>(session, LOOKUP_ADDRESSES, { postcode_search: postcode });
    return rowsToAddresses(rows, postcode);
  },

  async getCollections(address: BinAddress): Promise<BinCollection[]> {
    const uprn = String(address.uprn).trim();
    if (!/^\d+$/.test(uprn)) throw new Error('Thurrock: invalid UPRN');
    const session = await openSession();
    const auth = await runLookup<{ AuthenticateResponse?: string }>(session, LOOKUP_AUTH, {});
    const token = auth[0]?.AuthenticateResponse;
    if (!token) throw new Error('Thurrock: no Bartec token from the form');
    const now = new Date();
    const from = londonToday(now);
    const to = new Date(Date.parse(`${from}T00:00:00Z`) + HORIZON_DAYS * DAY_MS).toISOString().slice(0, 10);
    const rows = await runLookup<ThurrockBinRow>(session, LOOKUP_BINS, {
      AuthenticateResponse: token,
      LookupUPRN: uprn,
      MinLimitDate: from,
      MaxLimitDate: to,
    });
    return rowsToCollections(rows, now);
  },
};

export { GSS_CODE as THURROCK_GSS_CODE };
