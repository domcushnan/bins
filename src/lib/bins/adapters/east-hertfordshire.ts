/**
 * East Hertfordshire District Council bin day adapter.
 * GSS: E07000242
 *
 * East Herts' "Find your bin collection day" page links to an AchieveForms
 * (Granicus/Firmstep) form, "When are my Bin Collection days?", on
 * eastherts-self.achieveservice.com. The form's two lookups run through the
 * apibroker as plain JSON:
 *
 *   1. GET  /authapi/isauthenticated?uri=…/service/Bins___When_are_my_Bin_Collection_days
 *        → { "auth-session": sid } plus session cookies (the broker answers
 *          {"result":"logout"} without them)
 *   2. POST /apibroker/runLookup?id=ffd7cff10d464  {postcode_search}
 *        → rows_data keyed by row: { display, uprn, … }
 *   3. POST /apibroker/runLookup?id=6accfd6441228  {addressUPRN, inputUPRN}
 *        → rows_data["0"]: {Refuse,Recycling,Paper,GW,Food}{ServiceName,NextDate}
 *          where ServiceName reads like "Refuse (Purple)" and NextDate like
 *          "Wednesday 23rd December" (no year).
 *
 * Lookup ids and field names come from the form definition. Each stream
 * gives only its next date, so the schedule holds one entry per stream.
 */

import type { BinAdapter } from './base';
import type { BinAddress, BinCollection } from '../types';
import { BROWSER_UA, normalisePostcode, parseUkDate } from '../parsing';
import { firmstepLookupHeaders, firmstepLookupUrl, type FirmstepSession } from './_firmstep';

const GSS_CODE = 'E07000242';
const PORTAL = 'https://eastherts-self.achieveservice.com';
const SERVICE = 'Bins___When_are_my_Bin_Collection_days';
const SECTION = 'Collection Days';
const ADDRESS_LOOKUP_ID = 'ffd7cff10d464';
const COLLECTION_LOOKUP_ID = '6accfd6441228';
const TIMEOUT_MS = 20_000;

type Row = Record<string, unknown>;

interface LookupResponse {
  integration?: { transformed?: { rows_data?: Record<string, Row> | Row[] } };
}

const STREAMS: Array<{
  prefix: string;
  bin_type: BinCollection['bin_type'];
  colour: string;
  frequency: BinCollection['frequency'];
}> = [
  { prefix: 'Refuse', bin_type: 'general', colour: 'purple', frequency: 'fortnightly' },
  { prefix: 'Recycling', bin_type: 'recycling', colour: 'black', frequency: 'fortnightly' },
  { prefix: 'Paper', bin_type: 'recycling', colour: 'blue', frequency: 'unknown' },
  { prefix: 'GW', bin_type: 'garden', colour: 'brown', frequency: 'fortnightly' },
  { prefix: 'Food', bin_type: 'food', colour: 'unknown', frequency: 'weekly' },
];

const COLOUR_WORDS = /^(black|blue|brown|green|grey|purple|red|white|yellow|orange)$/i;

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

export function parseEastHertsAddresses(body: LookupResponse, postcode: string): BinAddress[] {
  const out: BinAddress[] = [];
  for (const row of rowsOf(body)) {
    const uprn = String(row.uprn ?? '').trim();
    const display = String(row.display ?? '').replace(/\s+/g, ' ').trim();
    if (/^\d+$/.test(uprn) && display) out.push({ uprn, display, postcode });
  }
  return out;
}

export function parseEastHertsCollections(body: LookupResponse, now: Date = new Date()): BinCollection[] {
  const row = rowsOf(body)[0] ?? {};
  const today = londonToday(now);
  const out: BinCollection[] = [];
  for (const s of STREAMS) {
    const name = String(row[`${s.prefix}ServiceName`] ?? '').replace(/\s+/g, ' ').trim();
    const rawDate = String(row[`${s.prefix}NextDate`] ?? '').trim();
    if (!rawDate) continue;
    const date = parseUkDate(rawDate, now);
    if (!date || date < today) continue;
    const bracket = /\(([^)]+)\)/.exec(name)?.[1]?.trim() ?? '';
    out.push({
      bin_type: s.bin_type,
      date,
      colour: COLOUR_WORDS.test(bracket) ? bracket.toLowerCase() : s.colour,
      frequency: s.frequency,
      notes: name || undefined,
    });
  }
  return out.sort((a, b) => a.date.localeCompare(b.date));
}

/** Start an apibroker session; the broker needs both the sid and its cookies. */
async function openSession(): Promise<FirmstepSession> {
  const params = new URLSearchParams({
    uri: `${PORTAL}/service/${SERVICE}`,
    hostname: new URL(PORTAL).hostname,
    withCredentials: 'true',
  });
  const res = await fetch(`${PORTAL}/authapi/isauthenticated?${params}`, {
    headers: { Accept: 'application/json', 'User-Agent': BROWSER_UA, 'X-Requested-With': 'XMLHttpRequest' },
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  if (!res.ok) throw new Error(`East Herts bin lookup: session HTTP ${res.status}`);
  const json = (await res.json().catch(() => null)) as { 'auth-session'?: string } | null;
  const sid = json?.['auth-session'];
  if (!sid) throw new Error('East Herts bin lookup: no auth-session');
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
    headers: { ...firmstepLookupHeaders(PORTAL, SERVICE, session), 'User-Agent': BROWSER_UA },
    body: JSON.stringify({ formValues }),
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  if (!res.ok) throw new Error(`East Herts bin lookup: runLookup ${lookupId} HTTP ${res.status}`);
  const body = (await res.json().catch(() => null)) as LookupResponse | null;
  if (!body || typeof body !== 'object' || !body.integration) {
    throw new Error(`East Herts bin lookup: unexpected runLookup ${lookupId} response`);
  }
  return body;
}

export const eastHertfordshireAdapter: BinAdapter = {
  async lookupAddresses(rawPostcode: string): Promise<BinAddress[]> {
    const postcode = normalisePostcode(rawPostcode);
    const session = await openSession();
    const body = await runLookup(session, ADDRESS_LOOKUP_ID, { postcode_search: postcode });
    return parseEastHertsAddresses(body, postcode);
  },

  async getCollections(address: BinAddress): Promise<BinCollection[]> {
    const uprn = String(address.uprn).trim();
    if (!/^\d+$/.test(uprn)) throw new Error('East Herts bin lookup: invalid UPRN');
    const session = await openSession();
    const body = await runLookup(session, COLLECTION_LOOKUP_ID, { addressUPRN: uprn, inputUPRN: uprn });
    return parseEastHertsCollections(body);
  },
};

export { GSS_CODE as EAST_HERTFORDSHIRE_GSS_CODE };
