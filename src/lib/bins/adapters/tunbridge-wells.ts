/**
 * Tunbridge Wells Borough Council bin day adapter.
 * GSS: E07000116
 *
 * The council's "Check your bin collection day" service is an AchieveForms
 * (Granicus/Firmstep) form on mytwbc.tunbridgewells.gov.uk. Its lookups run
 * through the apibroker as plain JSON, so the main council site (which sits
 * behind a bot challenge) is never called:
 *
 *   1. GET  /authapi/isauthenticated?uri=…  → { "auth-session": sid } + cookies
 *   2. POST /apibroker/runLookup?id=11c66af5fbe94
 *        { formValues: { Property: { postcode_search } } }
 *        → rows_data keyed by row: { display, uprn, postcode, … }
 *   3. POST /apibroker/runLookup?id=6314720683f30
 *        { formValues: { Property: { siteReference: uprn } } }
 *        → rows_data rows: { collectionType, nextDate, nextDateUnformatted }
 *          with nextDateUnformatted as DD/MM/YYYY.
 *
 * Lookup ids and field names come from the published form definition. Only
 * the two read lookups are called; nothing is submitted.
 */

import type { BinAdapter } from './base';
import type { BinAddress, BinCollection } from '../types';
import {
  BROWSER_UA,
  assertNotBlocked,
  dedupeCollections,
  inferBinType,
  normalisePostcode,
  parseUkDate,
} from '../parsing';
import { firmstepLookupUrl, type FirmstepSession } from './_firmstep';
import { londonToday } from './_localgov-strict';

const GSS_CODE = 'E07000116';
const PORTAL = 'https://mytwbc.tunbridgewells.gov.uk';
const SECTION = 'Property';
const ADDRESS_LOOKUP_ID = '11c66af5fbe94';
const COLLECTION_LOOKUP_ID = '6314720683f30';
const TAG = 'Tunbridge Wells';
const TIMEOUT_MS = 20_000;

type Row = Record<string, unknown>;
interface LookupResponse {
  integration?: { transformed?: { rows_data?: Record<string, Row> | Row[] } };
}

function str(v: unknown): string {
  return typeof v === 'string' ? v.trim() : typeof v === 'number' ? String(v) : '';
}

function rowsOf(body: LookupResponse): Row[] {
  const rows = body.integration?.transformed?.rows_data;
  if (!rows) return [];
  return Array.isArray(rows) ? rows : Object.values(rows);
}

// ── Parsing ──────────────────────────────────────────────────────────────────

export function parseTunbridgeWellsAddresses(body: LookupResponse, postcode: string): BinAddress[] {
  const out: BinAddress[] = [];
  const seen = new Set<string>();
  for (const row of rowsOf(body)) {
    const uprn = str(row.uprn);
    const display = str(row.display);
    if (!/^\d+$/.test(uprn) || !display || seen.has(uprn)) continue;
    seen.add(uprn);
    out.push({ uprn, display, postcode: str(row.postcode) || postcode });
  }
  return out;
}

// The lookup names the stream but not the container colour.
const COLOUR = 'unknown';

export function parseTunbridgeWellsCollections(body: LookupResponse, now: Date = new Date()): BinCollection[] {
  const today = londonToday(now);
  const out: BinCollection[] = [];
  for (const row of rowsOf(body)) {
    const type = str(row.collectionType);
    const date = parseUkDate(str(row.nextDateUnformatted)) ?? parseUkDate(str(row.nextDate), now);
    if (!type || !date || date < today) continue;
    const bin_type = inferBinType(type);
    out.push({ bin_type, date, colour: COLOUR, frequency: 'unknown', notes: type });
  }
  return dedupeCollections(out).sort((a, b) => a.date.localeCompare(b.date));
}

// ── HTTP ─────────────────────────────────────────────────────────────────────

/** Start an apibroker session (sid plus its cookies). */
async function openSession(): Promise<FirmstepSession> {
  const params = new URLSearchParams({
    uri: `${PORTAL}/en`,
    hostname: new URL(PORTAL).hostname,
    withCredentials: 'true',
  });
  let res: Response | null = null;
  try {
    res = await fetch(`${PORTAL}/authapi/isauthenticated?${params}`, {
      headers: { Accept: 'application/json', 'User-Agent': BROWSER_UA, 'X-Requested-With': 'XMLHttpRequest' },
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch {
    res = null;
  }
  const text = res ? await res.text() : null;
  assertNotBlocked(res, text, TAG);
  if (!res!.ok) throw new Error(`${TAG}: session HTTP ${res!.status}`);
  let sid: string | undefined;
  try {
    sid = (JSON.parse(text ?? '') as { 'auth-session'?: string })['auth-session'];
  } catch {
    sid = undefined;
  }
  if (!sid) throw new Error(`${TAG}: no auth-session`);
  const list = typeof res!.headers.getSetCookie === 'function' ? res!.headers.getSetCookie() : [];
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
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    Accept: 'application/json, text/javascript, */*; q=0.01',
    Origin: PORTAL,
    Referer: `${PORTAL}/fillform/?iframe_id=fillform-frame-1&db_id=`,
    'X-Requested-With': 'XMLHttpRequest',
    'User-Agent': BROWSER_UA,
  };
  if (session.cookies) headers.Cookie = session.cookies;
  let res: Response | null = null;
  try {
    res = await fetch(firmstepLookupUrl(PORTAL, lookupId, session), {
      method: 'POST',
      headers,
      body: JSON.stringify({ formValues }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch {
    res = null;
  }
  const text = res ? await res.text() : null;
  assertNotBlocked(res, text, TAG);
  if (!res!.ok) throw new Error(`${TAG}: runLookup ${lookupId} HTTP ${res!.status}`);
  let body: LookupResponse | null = null;
  try {
    body = JSON.parse(text ?? '') as LookupResponse;
  } catch {
    body = null;
  }
  if (!body || typeof body !== 'object' || !body.integration) {
    throw new Error(`${TAG}: unexpected runLookup ${lookupId} response`);
  }
  return body;
}

export const tunbridgeWellsAdapter: BinAdapter = {
  async lookupAddresses(rawPostcode: string): Promise<BinAddress[]> {
    const postcode = normalisePostcode(rawPostcode);
    const session = await openSession();
    const body = await runLookup(session, ADDRESS_LOOKUP_ID, { postcode_search: postcode });
    return parseTunbridgeWellsAddresses(body, postcode);
  },

  async getCollections(address: BinAddress): Promise<BinCollection[]> {
    const uprn = String(address.uprn).trim();
    if (!/^\d+$/.test(uprn)) throw new Error(`${TAG}: invalid UPRN`);
    const session = await openSession();
    const body = await runLookup(session, COLLECTION_LOOKUP_ID, { siteReference: uprn });
    return parseTunbridgeWellsCollections(body);
  },
};

export { GSS_CODE as TUNBRIDGE_WELLS_GSS_CODE };
