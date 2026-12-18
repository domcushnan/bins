/**
 * Tendring District Council bin day adapter.
 * GSS: E07000076
 *
 * tendringdc.gov.uk links to an AchieveForms (Granicus/Firmstep) service,
 * "Rubbish and recycling collection days", on tendring-self.achieveservice.com.
 * The form's lookups run through the apibroker as plain JSON:
 *
 *   1. GET  /authapi/isauthenticated?uri=…/en/service/Rubbish_and_recycling_collection_days
 *        → { "auth-session": sid } plus session cookies
 *   2. POST /apibroker/runLookup?id=5bacce91c0d86  {postcode_search}
 *        → rows_data: { display, uprn, … } per address
 *   3. POST /apibroker/runLookup?id=6347acbadc425  {uprn, selectedUPRN}
 *        → rows_data["0"]: {Refuse,DMR,Paper,Food,Garden}NextCol as
 *          "DD/MM/YYYY 00:00:00", plus ActiveGardenCollection
 *
 * Each stream gives its next date only, so the schedule holds one entry per
 * stream. Refuse goes out in sacks, dry mixed recycling in the red box and
 * paper/card in the green box.
 */

import type { BinAdapter } from './base';
import type { BinAddress, BinCollection } from '../types';
import { BROWSER_UA, normalisePostcode, parseUkDate } from '../parsing';
import { firmstepLookupHeaders, firmstepLookupUrl, type FirmstepSession } from './_firmstep';

const GSS_CODE = 'E07000076';
const PORTAL = 'https://tendring-self.achieveservice.com';
const SERVICE = 'Rubbish_and_recycling_collection_days';
const SERVICE_PATH = '/en/service/';
const SECTION = 'Section 1';
const ADDRESS_LOOKUP_ID = '5bacce91c0d86';
const COLLECTION_LOOKUP_ID = '6347acbadc425';
const TIMEOUT_MS = 20_000;

type Row = Record<string, unknown>;

interface LookupResponse {
  integration?: { transformed?: { rows_data?: Record<string, Row> | Row[] } };
}

const STREAMS: Array<{
  prefix: string;
  label: string;
  bin_type: BinCollection['bin_type'];
  colour: string;
  frequency: BinCollection['frequency'];
}> = [
  { prefix: 'Refuse', label: 'Rubbish', bin_type: 'general', colour: 'black', frequency: 'fortnightly' },
  { prefix: 'DMR', label: 'Mixed recycling (red box)', bin_type: 'recycling', colour: 'red', frequency: 'fortnightly' },
  { prefix: 'Paper', label: 'Paper and card (green box)', bin_type: 'recycling', colour: 'green', frequency: 'fortnightly' },
  { prefix: 'Food', label: 'Food waste', bin_type: 'food', colour: 'unknown', frequency: 'weekly' },
  { prefix: 'Garden', label: 'Garden waste', bin_type: 'garden', colour: 'unknown', frequency: 'fortnightly' },
];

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

export function parseTendringAddresses(body: LookupResponse, postcode: string): BinAddress[] {
  const out: BinAddress[] = [];
  for (const row of rowsOf(body)) {
    const uprn = String(row.uprn ?? '').trim();
    const display = String(row.display ?? row.name ?? '').replace(/\s+/g, ' ').trim();
    if (/^\d+$/.test(uprn) && display) out.push({ uprn, display, postcode });
  }
  return out;
}

export function parseTendringCollections(body: LookupResponse, now: Date = new Date()): BinCollection[] {
  const row = rowsOf(body)[0] ?? {};
  const today = londonToday(now);
  const out: BinCollection[] = [];
  for (const s of STREAMS) {
    if (s.prefix === 'Garden' && String(row.ActiveGardenCollection ?? '1').trim() === '0') continue;
    const raw = String(row[`${s.prefix}NextCol`] ?? '').trim();
    if (!raw) continue;
    const date = parseUkDate(raw.split(' ')[0], now);
    if (!date || date < today) continue;
    const week = String(row[`${s.prefix}Week`] ?? '').trim();
    out.push({
      bin_type: s.bin_type,
      date,
      colour: s.colour,
      frequency: /^weekly$/i.test(week) ? 'weekly' : s.frequency,
      notes: s.label,
    });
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
  if (!res.ok) throw new Error(`Tendring bin lookup: session HTTP ${res.status}`);
  const json = (await res.json().catch(() => null)) as { 'auth-session'?: string } | null;
  const sid = json?.['auth-session'];
  if (!sid) throw new Error('Tendring bin lookup: no auth-session');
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
  if (!res.ok) throw new Error(`Tendring bin lookup: runLookup ${lookupId} HTTP ${res.status}`);
  const body = (await res.json().catch(() => null)) as LookupResponse | null;
  if (!body || typeof body !== 'object' || !body.integration) {
    throw new Error(`Tendring bin lookup: unexpected runLookup ${lookupId} response`);
  }
  return body;
}

export const tendringAdapter: BinAdapter = {
  async lookupAddresses(rawPostcode: string): Promise<BinAddress[]> {
    const postcode = normalisePostcode(rawPostcode);
    const session = await openSession();
    const body = await runLookup(session, ADDRESS_LOOKUP_ID, { postcode_search: postcode });
    return parseTendringAddresses(body, postcode);
  },

  async getCollections(address: BinAddress): Promise<BinCollection[]> {
    const uprn = String(address.uprn).trim();
    if (!/^\d+$/.test(uprn)) throw new Error('Tendring bin lookup: invalid UPRN');
    const session = await openSession();
    const body = await runLookup(session, COLLECTION_LOOKUP_ID, { uprn, selectedUPRN: uprn });
    if (rowsOf(body).length === 0) throw new Error('Tendring bin lookup: no record for address');
    return parseTendringCollections(body);
  },
};

export { GSS_CODE as TENDRING_GSS_CODE };
