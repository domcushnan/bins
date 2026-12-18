/**
 * Stevenage Borough Council bin day adapter.
 * GSS: E07000243
 *
 * "My bin collection schedule" is an AchieveForms (Granicus/Firmstep) form on
 * stevenage-self.achieveservice.com. Its lookups run through the apibroker as
 * plain JSON, so no browser is needed:
 *
 *   1. GET  /authapi/isauthenticated?uri=…/service/my_bin_collection_schedule
 *        → { "auth-session": sid } plus session cookies
 *   2. POST /apibroker/runLookup?id=5bacaad975c70  {postcode_search}
 *        → rows_data keyed by row: { display, house, street, town, postcode, uprn, … }
 *   3. POST /apibroker/runLookup?id=5e55337a540d4  (no inputs)
 *        → rows_data["0"].token, a short-lived token for the collections service
 *   4. POST /apibroker/runLookup?id=64ba8cee353e6  {token, LLPGUPRN, address
 *        fields, MinimumDateLookAhead, MaximumDateLookAhead (yyyy-MM-dd)}
 *        → rows_data: { bintype, collectiondate: "Saturday 19 December 2026" }
 *
 * Lookup ids and field names come from the form definition. The form is never
 * submitted; these are the same read-only lookups it runs while being filled.
 */

import type { BinAdapter } from './base';
import type { BinAddress, BinCollection } from '../types';
import {
  assertNotBlocked,
  dedupeCollections,
  normalisePostcode,
  parseUkDate,
  safeFetch,
} from '../parsing';
import { londonToday } from './_localgov-strict';
import {
  firmstepLookupHeaders,
  firmstepLookupUrl,
  type FirmstepSession,
} from './_firmstep';

const GSS_CODE = 'E07000243';
const PORTAL = 'https://stevenage-self.achieveservice.com';
const SERVICE = 'my_bin_collection_schedule';
const SECTION = 'Section 1';
const ADDRESS_LOOKUP_ID = '5bacaad975c70';
const TOKEN_LOOKUP_ID = '5e55337a540d4';
const COLLECTION_LOOKUP_ID = '64ba8cee353e6';
const LOOKAHEAD_MONTHS = 3;
const TAG = 'Stevenage';

type Row = Record<string, unknown>;

interface LookupResponse {
  status?: string;
  integration?: { transformed?: { rows_data?: Record<string, Row> | Row[] } };
}

function rowsOf(json: LookupResponse): Row[] {
  const rows = json.integration?.transformed?.rows_data;
  if (!rows) return [];
  return Array.isArray(rows) ? rows : Object.values(rows);
}

function str(v: unknown): string {
  return typeof v === 'string' || typeof v === 'number' ? String(v).replace(/\s+/g, ' ').trim() : '';
}

/** Open a form session; `guard` applies the blocked-lookup check. */
async function openSession(guard: boolean): Promise<FirmstepSession> {
  const params = new URLSearchParams({
    uri: `${PORTAL}/service/${SERVICE}`,
    hostname: new URL(PORTAL).hostname,
    withCredentials: 'true',
  });
  const res = await safeFetch(`${PORTAL}/authapi/isauthenticated?${params}`, {
    headers: { Accept: 'application/json', 'X-Requested-With': 'XMLHttpRequest', Referer: `${PORTAL}/` },
    tag: 'stevenage',
  });
  const body = res ? await res.text() : null;
  if (guard) assertNotBlocked(res, body, TAG);
  if (!res || !res.ok || body === null) throw new Error(`${TAG}: could not open a form session`);
  let sid: string | undefined;
  try {
    sid = (JSON.parse(body) as { 'auth-session'?: string })['auth-session'];
  } catch {
    sid = undefined;
  }
  if (!sid) throw new Error(`${TAG}: could not open a form session`);
  const list = typeof res.headers.getSetCookie === 'function' ? res.headers.getSetCookie() : [];
  const cookies = list.map(c => c.split(';')[0].trim()).filter(Boolean).join('; ');
  return { sid, cookies: cookies || undefined };
}

/** Run one apibroker lookup; returns the response body and parsed JSON. */
async function runLookup(
  session: FirmstepSession,
  id: string,
  values: Record<string, string>,
  guard: boolean,
): Promise<LookupResponse> {
  const formValues = {
    [SECTION]: Object.fromEntries(Object.entries(values).map(([k, v]) => [k, { value: v }])),
  };
  const res = await safeFetch(firmstepLookupUrl(PORTAL, id, session), {
    method: 'POST',
    headers: firmstepLookupHeaders(PORTAL, SERVICE, session),
    body: JSON.stringify({ formValues }),
    tag: 'stevenage',
  });
  const body = res ? await res.text() : null;
  if (guard) assertNotBlocked(res, body, TAG);
  if (!res || !res.ok || body === null) throw new Error(`${TAG} lookup HTTP ${res?.status ?? 'no answer'}`);
  let json: LookupResponse & { result?: string };
  try {
    json = JSON.parse(body);
  } catch {
    throw new Error(`${TAG} lookup returned non-JSON`);
  }
  if (json.result === 'logout' || json.status === 'error') throw new Error(`${TAG} lookup failed`);
  return json;
}

export function stevenageAddresses(rows: Row[], postcode: string): BinAddress[] {
  const seen = new Set<string>();
  const out: BinAddress[] = [];
  for (const r of rows) {
    const uprn = str(r.uprn).replace(/^0+(?=\d)/, '');
    if (!/^\d{5,12}$/.test(uprn) || seen.has(uprn)) continue;
    const display = str(r.display) || [str(r.house), str(r.street), str(r.town)].filter(Boolean).join(', ');
    if (!display) continue;
    seen.add(uprn);
    out.push({ uprn, display, postcode });
  }
  return out;
}

function binTypeFor(name: string): BinCollection['bin_type'] {
  if (/food/i.test(name)) return 'food';
  if (/garden/i.test(name)) return 'garden';
  if (/recycl|paper|card/i.test(name)) return 'recycling';
  if (/glass/i.test(name)) return 'glass';
  if (/general|refuse|rubbish|residual/i.test(name)) return 'general';
  return 'other';
}

export function stevenageCollections(rows: Row[], now: Date = new Date()): BinCollection[] {
  const today = londonToday(now);
  const out: BinCollection[] = [];
  for (const r of rows) {
    const name = str(r.bintype);
    const date = parseUkDate(str(r.collectiondate).replace(/^[A-Za-z]+,?\s+/, ''), now);
    if (!name || !date || date < today) continue;
    out.push({
      bin_type: binTypeFor(name),
      date,
      colour: /\b(black|green|brown|blue|grey|purple)\b/i.exec(name)?.[1]?.toLowerCase() ?? 'unknown',
      frequency: 'unknown',
      notes: name,
    });
  }
  return dedupeCollections(out).sort((a, b) => a.date.localeCompare(b.date));
}

function isoDate(d: Date): string {
  return d.toISOString().slice(0, 10);
}

export const stevenageAdapter: BinAdapter = {
  async lookupAddresses(rawPostcode: string): Promise<BinAddress[]> {
    const postcode = normalisePostcode(rawPostcode);
    const session = await openSession(true);
    const json = await runLookup(session, ADDRESS_LOOKUP_ID, { postcode_search: postcode }, true);
    return stevenageAddresses(rowsOf(json), postcode);
  },

  async getCollections(address: BinAddress): Promise<BinCollection[]> {
    if (!/^\d{1,12}$/.test(address.uprn)) throw new Error(`${TAG}: invalid UPRN`);
    const postcode = normalisePostcode(address.postcode);
    const session = await openSession(false);

    // The schedule lookup wants the address row the form would have chosen.
    const found = rowsOf(await runLookup(session, ADDRESS_LOOKUP_ID, { postcode_search: postcode }, false))
      .find(r => str(r.uprn).replace(/^0+(?=\d)/, '') === address.uprn) ?? {};
    const tokenRows = rowsOf(await runLookup(session, TOKEN_LOOKUP_ID, {}, false));
    const token = str(tokenRows[0]?.token);
    if (!token) throw new Error(`${TAG}: no collections token`);

    const now = new Date();
    const until = new Date(now);
    until.setUTCMonth(until.getUTCMonth() + LOOKAHEAD_MONTHS);
    const uprn = str(found.uprn) || address.uprn;
    const json = await runLookup(session, COLLECTION_LOOKUP_ID, {
      token,
      source: 'Self',
      loggedIn: 'false',
      postcode_search: postcode,
      listSelectAddress: uprn,
      house: str(found.house),
      street: str(found.street),
      town: str(found.town),
      postcode: str(found.postcode) || postcode,
      LLPGUPRN: uprn,
      endDateFigure: String(LOOKAHEAD_MONTHS),
      buttonClicked: 'true',
      MinimumDateLookAhead: londonToday(now),
      MaximumDateLookAhead: isoDate(until),
    }, false);
    return stevenageCollections(rowsOf(json), now);
  },
};

export { GSS_CODE as STEVENAGE_GSS_CODE };
