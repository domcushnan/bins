/**
 * East Suffolk Council bin day adapter.
 * GSS: E07000244
 *
 * "Bin collection dates finder" on my.eastsuffolk.gov.uk is a Granicus
 * AchieveForms (Firmstep) form. We call the form's own lookups:
 *
 *   1. GET  /authapi/isauthenticated?uri=…  → { "auth-session": sid }
 *   2. POST /apibroker/runLookup?id=60647bd7e6892  (alt_postcode_search)
 *        → rows_data keyed by row: { display, uprn, … }
 *   3. POST /apibroker/runLookup?id=59e73f8bd860c
 *        → rows_data[0].AuthenticateResponse, a short-lived Bartec token
 *   4. POST /apibroker/runLookup?id=68f900a32e7a4  (finalUPRN, token, date range)
 *        → rows_data: { CollectionType, CollectionTypeDescriptive, CollectionDate }
 *
 * We ask for the next eight weeks and keep today onwards.
 */

import type { BinAdapter } from './base';
import type { BinAddress, BinCollection } from '../types';
import { assertNotBlocked, normalisePostcode, safeFetch } from '../parsing';
import { londonDateKey } from '../collection-time';
import {
  acquireFirmstepSession,
  firmstepLookupHeaders,
  firmstepLookupUrl,
  type FirmstepSession,
} from './_firmstep';

const GSS_CODE = 'E07000244';
const BASE = 'https://my.eastsuffolk.gov.uk';
const SERVICE = 'Bin_collection_dates_finder';
const ADDRESS_LOOKUP = '60647bd7e6892';
const TOKEN_LOOKUP = '59e73f8bd860c';
const SCHEDULE_LOOKUP = '68f900a32e7a4';
const WINDOW_DAYS = 56;
const TAG = 'East Suffolk';

export interface EastSuffolkAddressRow {
  display?: string;
  uprn?: string;
  alt_postcode?: string;
}

export interface EastSuffolkJobRow {
  CollectionType?: string;
  CollectionTypeDescriptive?: string;
  CollectionDate?: string;
}

interface LookupJson {
  integration?: { transformed?: { rows_data?: Record<string, Record<string, unknown>> | unknown[] } };
}

function rowsOf<T>(json: LookupJson | null): T[] {
  const rows = json?.integration?.transformed?.rows_data;
  if (rows === undefined || rows === null) throw new Error(`${TAG}: lookup returned no rows_data`);
  return (Array.isArray(rows) ? rows : Object.values(rows)) as T[];
}

export function eastSuffolkAddresses(rows: EastSuffolkAddressRow[], postcode: string): BinAddress[] {
  const seen = new Set<string>();
  const out: BinAddress[] = [];
  for (const r of rows) {
    const uprn = String(r.uprn ?? '').trim();
    const display = String(r.display ?? '').replace(/\s+/g, ' ').replace(/\s+,/g, ',').trim();
    if (!/^\d+$/.test(uprn) || !display || seen.has(uprn)) continue;
    seen.add(uprn);
    out.push({ uprn, display, postcode: r.alt_postcode?.trim() || postcode });
  }
  return out;
}

function classify(text: string): { bin_type: BinCollection['bin_type']; colour: string } {
  if (/food/i.test(text)) return { bin_type: 'food', colour: 'unknown' };
  if (/garden/i.test(text)) return { bin_type: 'garden', colour: 'brown' };
  if (/paper|card/i.test(text)) return { bin_type: 'recycling', colour: 'green' };
  if (/plastic|metal|container|recycl/i.test(text)) return { bin_type: 'recycling', colour: 'blue' };
  if (/residual|general|refuse|rubbish/i.test(text)) return { bin_type: 'general', colour: 'black' };
  return { bin_type: 'other', colour: 'unknown' };
}

/** Strip the leading coloured-square emoji the form adds to its labels. */
function cleanLabel(s: string): string {
  return s.replace(/[^\p{L}\p{N}(]+/u, '').replace(/\s+/g, ' ').trim();
}

export function eastSuffolkCollections(rows: EastSuffolkJobRow[], now: Date = new Date()): BinCollection[] {
  const today = londonDateKey(now);
  const seen = new Set<string>();
  const out: BinCollection[] = [];
  for (const r of rows) {
    const date = String(r.CollectionDate ?? '').slice(0, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || date < today) continue;
    const label = cleanLabel(String(r.CollectionTypeDescriptive ?? '')) || String(r.CollectionType ?? '').trim();
    const { bin_type, colour } = classify(`${r.CollectionType ?? ''} ${label}`);
    const key = `${date}|${bin_type}|${label}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ bin_type, date, colour, frequency: 'unknown', notes: label || undefined });
  }
  return out.sort((a, b) => a.date.localeCompare(b.date));
}

async function session(): Promise<FirmstepSession> {
  const s = await acquireFirmstepSession(BASE, SERVICE);
  if (!s) throw new Error(`${TAG}: could not start a form session`);
  return s;
}

async function runLookup(
  s: FirmstepSession,
  id: string,
  formValues: Record<string, Record<string, { value: string }>>,
  forAddresses = false,
): Promise<LookupJson | null> {
  const res = await safeFetch(firmstepLookupUrl(BASE, id, s), {
    method: 'POST',
    tag: TAG,
    timeoutMs: 25_000,
    headers: firmstepLookupHeaders(BASE, SERVICE, s),
    body: JSON.stringify({ formValues, tokens: {}, isPublished: true, usePHPIntegrations: true }),
  });
  const text = res ? await res.text() : null;
  if (forAddresses) assertNotBlocked(res, text, TAG);
  if (!res) throw new Error(`${TAG}: lookup did not answer`);
  if (!res.ok) throw new Error(`${TAG}: lookup HTTP ${res.status}`);
  try {
    return JSON.parse(text ?? '') as LookupJson;
  } catch {
    throw new Error(`${TAG}: unexpected lookup response`);
  }
}

function isoDay(d: Date): string {
  return londonDateKey(d);
}

export const eastSuffolkAdapter: BinAdapter = {
  async lookupAddresses(rawPostcode: string): Promise<BinAddress[]> {
    const postcode = normalisePostcode(rawPostcode);
    const s = await session();
    const json = await runLookup(s, ADDRESS_LOOKUP, {
      'Section 1': { alt_postcode_search: { value: postcode } },
    }, true);
    return eastSuffolkAddresses(rowsOf<EastSuffolkAddressRow>(json), postcode);
  },

  async getCollections(address: BinAddress): Promise<BinCollection[]> {
    const s = await session();
    const tokenRows = rowsOf<{ AuthenticateResponse?: string }>(await runLookup(s, TOKEN_LOOKUP, {}));
    const token = tokenRows[0]?.AuthenticateResponse;
    if (!token) throw new Error(`${TAG}: no collection service token`);

    const now = new Date();
    const from = isoDay(now);
    const to = isoDay(new Date(now.getTime() + WINDOW_DAYS * 86_400_000));
    const json = await runLookup(s, SCHEDULE_LOOKUP, {
      Details: {
        finalUPRN: { value: address.uprn },
        AuthenticateResponse: { value: token },
        date_from: { value: from },
        date_to: { value: to },
        date_from_formatted: { value: from },
        date_to_formatted: { value: to },
        minimum_date: { value: from },
        maximum_date: { value: to },
      },
    });
    return eastSuffolkCollections(rowsOf<EastSuffolkJobRow>(json), now);
  },
};

export { GSS_CODE as EAST_SUFFOLK_GSS_CODE };
