/**
 * Crawley Borough Council bin day adapter.
 * GSS: E07000226
 *
 * The council's "collection days" page links to the myCrawley "Check bin
 * collections" service (my.crawley.gov.uk, a Granicus AchieveForms portal).
 * Its form runs three read-only apibroker lookups as plain JSON:
 *
 *   1. GET  /authapi/isauthenticated?uri=…/en/service/check_my_bin_collection
 *        → { "auth-session": sid } plus session cookies
 *   2. POST /apibroker/runLookup?id=5ae1ea87c883f  {Address.PostcodeSearch}
 *        → rows_data keyed by row: { display, uprn, usrn, … }
 *   3. POST /apibroker/runLookup?id=57758beebe7a3  {Address.uprn}
 *        → rows_data["0"].usrn (the street id the schedule lookup needs)
 *   4. POST /apibroker/runLookup?id=5b4f0ec5f13f4
 *        {Address.address = {uprn, usrn}, dayConverted = today, getCollection}
 *        → rows_data["0"]: {rubbish,recycle,green,food,caddy}{DateCurrent,DateNext}
 *          with dates like "Tuesday 22 December" (no year).
 *
 * Lookup ids and field names come from the published form definition.
 * Past dates (London time) are dropped.
 */

import type { BinAdapter } from './base';
import type { BinAddress, BinCollection } from '../types';
import {
  LookupBlockedError,
  assertNotBlocked,
  dedupeCollections,
  normalisePostcode,
  parseUkDate,
  safeFetch,
} from '../parsing';
import {
  acquireFirmstepSession,
  firmstepLookupHeaders,
  firmstepLookupUrl,
  type FirmstepSession,
} from './_firmstep';

export const GSS_CODE = 'E07000226';

const PORTAL = 'https://my.crawley.gov.uk';
const SERVICE = 'check_my_bin_collection';
const SERVICE_PATH = '/en/service/';
const ADDRESS_LOOKUP_ID = '5ae1ea87c883f';
const USRN_LOOKUP_ID = '57758beebe7a3';
const SCHEDULE_LOOKUP_ID = '5b4f0ec5f13f4';
const TAG = 'Crawley';

type Row = Record<string, unknown>;

interface LookupResponse {
  integration?: { transformed?: { rows_data?: Record<string, Row> | Row[] } };
}

function str(v: unknown): string {
  return typeof v === 'string' ? v.trim() : typeof v === 'number' ? String(v) : '';
}

function rowsOf(json: LookupResponse): Row[] {
  const rd = json.integration?.transformed?.rows_data;
  if (!rd) return [];
  return Array.isArray(rd) ? rd : Object.values(rd);
}

function londonParts(now: Date): { iso: string; uk: string } {
  const iso = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Europe/London',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(now);
  const [y, m, d] = iso.split('-');
  return { iso, uk: `${d}/${m}/${y}` };
}

/** Address rows from the postcode lookup. */
export function parseCrawleyAddresses(json: LookupResponse, postcode: string): BinAddress[] {
  const seen = new Set<string>();
  const out: BinAddress[] = [];
  for (const row of rowsOf(json)) {
    const uprn = str(row.uprn) || str(row.name);
    const display = str(row.display).replace(/\s+/g, ' ');
    if (!/^\d+$/.test(uprn) || !display || seen.has(uprn)) continue;
    seen.add(uprn);
    out.push({ uprn, display, postcode: str(row.postcode) || postcode });
  }
  return out;
}

const STREAMS: ReadonlyArray<{
  prefix: string;
  bin_type: BinCollection['bin_type'];
  colour: string;
  frequency: BinCollection['frequency'];
  label: string;
}> = [
  { prefix: 'rubbish', bin_type: 'general', colour: 'green', frequency: 'fortnightly', label: 'Rubbish' },
  { prefix: 'recycle', bin_type: 'recycling', colour: 'red', frequency: 'fortnightly', label: 'Recycling' },
  { prefix: 'green', bin_type: 'garden', colour: 'green', frequency: 'fortnightly', label: 'Garden waste' },
  { prefix: 'food', bin_type: 'food', colour: 'grey', frequency: 'weekly', label: 'Food waste' },
  { prefix: 'caddy', bin_type: 'food', colour: 'grey', frequency: 'weekly', label: 'Food caddy' },
];

/** Collections from the schedule lookup's single row. */
export function parseCrawleySchedule(json: LookupResponse, now: Date = new Date()): BinCollection[] {
  const row = rowsOf(json)[0];
  if (!row) throw new Error(`${TAG}: schedule lookup returned no data`);
  const today = londonParts(now).iso;
  const out: BinCollection[] = [];
  for (const s of STREAMS) {
    const service = str(row[`${s.prefix}Service`]);
    for (const field of ['DateCurrent', 'DateNext']) {
      const raw = str(row[`${s.prefix}${field}`]);
      if (!raw) continue;
      const date = parseUkDate(raw, now);
      if (!date || date < today) continue;
      out.push({
        bin_type: s.bin_type,
        date,
        colour: s.colour,
        frequency: s.frequency,
        notes: service || s.label,
      });
    }
  }
  return dedupeCollections(out).sort((a, b) => a.date.localeCompare(b.date));
}

async function openSession(): Promise<FirmstepSession> {
  const session = await acquireFirmstepSession(PORTAL, SERVICE, SERVICE_PATH);
  if (!session) throw new LookupBlockedError(`${TAG}: could not start a myCrawley session`);
  return session;
}

async function runLookup(
  session: FirmstepSession,
  id: string,
  formValues: Record<string, unknown>,
  strict: boolean,
): Promise<LookupResponse> {
  const res = await safeFetch(firmstepLookupUrl(PORTAL, id, session), {
    method: 'POST',
    tag: TAG,
    headers: firmstepLookupHeaders(PORTAL, SERVICE, session, SERVICE_PATH),
    body: JSON.stringify({ formValues }),
  });
  const body = res ? await res.text() : null;
  if (strict) assertNotBlocked(res, body, TAG);
  if (!res || !res.ok) throw new Error(`${TAG}: lookup failed (HTTP ${res?.status ?? 'no answer'})`);
  try {
    return JSON.parse(body ?? '') as LookupResponse;
  } catch {
    throw new Error(`${TAG}: lookup returned an unexpected page`);
  }
}

export const crawleyAdapter: BinAdapter = {
  async lookupAddresses(postcode: string): Promise<BinAddress[]> {
    const pc = normalisePostcode(postcode);
    const session = await openSession();
    const json = await runLookup(
      session,
      ADDRESS_LOOKUP_ID,
      { Address: { PostcodeSearch: { value: pc } } },
      true,
    );
    return parseCrawleyAddresses(json, pc);
  },

  async getCollections(address: BinAddress): Promise<BinCollection[]> {
    const session = await openSession();
    const usrnJson = await runLookup(
      session,
      USRN_LOOKUP_ID,
      { Address: { uprn: { value: address.uprn } } },
      false,
    );
    const usrn = str(rowsOf(usrnJson)[0]?.usrn);
    const now = new Date();
    const json = await runLookup(
      session,
      SCHEDULE_LOOKUP_ID,
      {
        Address: {
          address: { value: { Address: { usrn: { value: usrn }, uprn: { value: address.uprn } } } },
          dayConverted: { value: londonParts(now).uk },
          getCollection: { value: 'true' },
          getWorksheets: { value: 'false' },
        },
      },
      false,
    );
    const row = rowsOf(json)[0];
    if (row && str(row.noCollections).toLowerCase() === 'true') return [];
    return parseCrawleySchedule(json, now);
  },
};
