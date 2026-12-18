/**
 * Epping Forest District Council bin day adapter.
 * GSS: E07000072
 *
 * eppingforestdc.gov.uk's "Check your bin collection day" links to an
 * AchieveForms (Granicus/Firmstep) service, "Check your collection day", on
 * eppingforestdc-self.achieveservice.com. Its lookups run through the
 * apibroker as plain JSON:
 *
 *   1. GET  /authapi/isauthenticated?uri=…/en/service/Check_your_collection_day
 *        → { "auth-session": sid } plus session cookies
 *   2. POST /apibroker/runLookup?id=603e231fa2367  {search: postcode}
 *        → rows_data: { display, uprn, postcode, … } per address
 *   3. POST /apibroker/runLookup?id=6651dfb99a74d  {LookupUPRN}
 *        → rows_data["0"]: <Stream>ServiceNextCollection as an ISO timestamp
 *          for GeneralWaste, Recycling, FoodWaste, FoodGarden, GardenWaste,
 *          Glass… ("0001-01-01…" or empty when the property has no service)
 *
 * Each stream gives its next date only, so the schedule holds one entry per
 * stream.
 */

import type { BinAdapter } from './base';
import type { BinAddress, BinCollection } from '../types';
import { BROWSER_UA, normalisePostcode } from '../parsing';
import { firmstepLookupHeaders, firmstepLookupUrl, type FirmstepSession } from './_firmstep';

const GSS_CODE = 'E07000072';
const PORTAL = 'https://eppingforestdc-self.achieveservice.com';
const SERVICE = 'Check_your_collection_day';
const SERVICE_PATH = '/en/service/';
const SECTION = 'Section 1';
const ADDRESS_LOOKUP_ID = '603e231fa2367';
const COLLECTION_LOOKUP_ID = '6651dfb99a74d';
const TIMEOUT_MS = 20_000;
const NEXT_SUFFIX = 'ServiceNextCollection';

type Row = Record<string, unknown>;

interface LookupResponse {
  integration?: { transformed?: { rows_data?: Record<string, Row> | Row[] } };
}

type Stream = Pick<BinCollection, 'bin_type' | 'colour' | 'frequency'> & { label: string };

/** Known stream prefixes; anything else falls back to name-based inference. */
const STREAMS: Record<string, Stream> = {
  GeneralWaste: { label: 'General waste (black-lidded bin)', bin_type: 'general', colour: 'black', frequency: 'fortnightly' },
  Recycling: { label: 'Recycling (blue-lidded bin)', bin_type: 'recycling', colour: 'blue', frequency: 'fortnightly' },
  FoodWaste: { label: 'Food waste (brown caddy)', bin_type: 'food', colour: 'brown', frequency: 'weekly' },
  FoodGarden: { label: 'Garden waste (green-lidded bin)', bin_type: 'garden', colour: 'green', frequency: 'fortnightly' },
  GardenWaste: { label: 'Garden waste (green-lidded bin)', bin_type: 'garden', colour: 'green', frequency: 'fortnightly' },
  Glass: { label: 'Glass', bin_type: 'glass', colour: 'unknown', frequency: 'unknown' },
  Clinical: { label: 'Clinical waste', bin_type: 'clinical', colour: 'unknown', frequency: 'unknown' },
};

function londonToday(now: Date): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Europe/London', year: 'numeric', month: '2-digit', day: '2-digit',
  }).format(now);
}

function rowsOf(body: LookupResponse): Row[] {
  const rows = body.integration?.transformed?.rows_data;
  if (!rows) return [];
  return Array.isArray(rows) ? rows : Object.values(rows);
}

export function parseEppingAddresses(body: LookupResponse, postcode: string): BinAddress[] {
  const out: BinAddress[] = [];
  const seen = new Set<string>();
  for (const row of rowsOf(body)) {
    const uprn = String(row.uprn ?? '').trim();
    const display = String(row.display ?? row.name ?? '').replace(/\s+/g, ' ').trim();
    if (!/^\d+$/.test(uprn) || !display || seen.has(uprn)) continue;
    seen.add(uprn);
    out.push({ uprn, display, postcode: String(row.postcode ?? '').trim() || postcode });
  }
  return out;
}

export function parseEppingCollections(body: LookupResponse, now: Date = new Date()): BinCollection[] {
  const row = rowsOf(body)[0] ?? {};
  const today = londonToday(now);
  const out: BinCollection[] = [];
  for (const [key, value] of Object.entries(row)) {
    if (!key.endsWith(NEXT_SUFFIX)) continue;
    const prefix = key.slice(0, -NEXT_SUFFIX.length);
    const date = /^(\d{4}-\d{2}-\d{2})/.exec(String(value ?? '').trim())?.[1];
    if (!date || date.startsWith('0001-') || date < today) continue;
    const stream = STREAMS[prefix];
    if (!stream) continue;
    const { label, ...rest } = stream;
    out.push({ ...rest, date, notes: label });
  }
  return out.sort((a, b) => a.date.localeCompare(b.date));
}

/** Start an apibroker session; the broker needs both the sid and its cookies. */
async function openSession(): Promise<FirmstepSession> {
  const params = new URLSearchParams({
    uri: `${PORTAL}${SERVICE_PATH}${SERVICE}`,
    hostname: new URL(PORTAL).hostname,
    withCredentials: 'true',
  });
  const res = await fetch(`${PORTAL}/authapi/isauthenticated?${params}`, {
    headers: { Accept: 'application/json', 'User-Agent': BROWSER_UA, 'X-Requested-With': 'XMLHttpRequest' },
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  if (!res.ok) throw new Error(`Epping Forest bin lookup: session HTTP ${res.status}`);
  const json = (await res.json().catch(() => null)) as { 'auth-session'?: string } | null;
  const sid = json?.['auth-session'];
  if (!sid) throw new Error('Epping Forest bin lookup: no auth-session');
  const list = typeof res.headers.getSetCookie === 'function' ? res.headers.getSetCookie() : [];
  const cookies = list.map(c => c.split(';')[0].trim()).filter(c => c.includes('=')).join('; ');
  return { sid, cookies: cookies || undefined };
}

async function runLookup(
  session: FirmstepSession,
  lookupId: string,
  fields: Record<string, string>,
): Promise<LookupResponse> {
  const formValues = {
    [SECTION]: Object.fromEntries(Object.entries(fields).map(([k, v]) => [k, { value: v }])),
  };
  const res = await fetch(firmstepLookupUrl(PORTAL, lookupId, session), {
    method: 'POST',
    headers: { ...firmstepLookupHeaders(PORTAL, SERVICE, session, SERVICE_PATH), 'User-Agent': BROWSER_UA },
    body: JSON.stringify({ formValues }),
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  if (!res.ok) throw new Error(`Epping Forest bin lookup: runLookup ${lookupId} HTTP ${res.status}`);
  const body = (await res.json().catch(() => null)) as LookupResponse | null;
  if (!body || typeof body !== 'object' || !body.integration) {
    throw new Error(`Epping Forest bin lookup: unexpected runLookup ${lookupId} response`);
  }
  return body;
}

export const eppingForestAdapter: BinAdapter = {
  async lookupAddresses(rawPostcode: string): Promise<BinAddress[]> {
    const postcode = normalisePostcode(rawPostcode);
    const session = await openSession();
    const body = await runLookup(session, ADDRESS_LOOKUP_ID, { search: postcode });
    return parseEppingAddresses(body, postcode);
  },

  async getCollections(address: BinAddress): Promise<BinCollection[]> {
    const uprn = String(address.uprn).trim();
    if (!/^\d+$/.test(uprn)) throw new Error('Epping Forest bin lookup: invalid UPRN');
    const session = await openSession();
    const body = await runLookup(session, COLLECTION_LOOKUP_ID, { LookupUPRN: uprn });
    if (rowsOf(body).length === 0) throw new Error('Epping Forest bin lookup: no record for address');
    return parseEppingCollections(body);
  },
};

export { GSS_CODE as EPPING_FOREST_GSS_CODE };
