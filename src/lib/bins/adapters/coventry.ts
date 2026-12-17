/**
 * Coventry City Council bin day adapter.
 * GSS: E08000026
 *
 * Coventry's "Find my bin day" service (linked from coventry.gov.uk's bin
 * collection calendar page) is a Granicus/Firmstep AchieveForms process on
 * myaccount.coventry.gov.uk. Address-level lookups go through apibroker:
 *
 *   GET  /authapi/isauthenticated?uri=…/service/find_my_bin_day → auth-session sid
 *   POST /apibroker/runLookup?id=61fa71ad65026  {AddressSearch: postcode}
 *     → rows_data keyed by UPRN: { display, uprn, … }
 *   POST /apibroker/runLookup?id=6a675c200be8f  {Address_UPRN: uprn}
 *     → rows_data["0"]: Bartec_{Refuse,Recycling,Garden,Food}_Date
 *       (ISO, "0001-01-01T00:00:00" when the stream doesn't apply) and
 *       Link_Calendar (the round's {Day}{Slot}bincollectioncalendar page).
 *
 * We return the Bartec next date per stream. (Link_Calendar points at
 * coventry.gov.uk/{Day}{Slot}bincollectioncalendar pages, which 404 as of
 * Dec 2026, so we don't follow it.)
 *
 * Lookup ids come from the form definitions (AF-Form-ea42a48d… and its
 * address subform AF-Form-c0fbf72c…). Non-collectable properties (offices,
 * etc.) get all-zero dates and hence an empty schedule.
 *
 * This replaces the old street-keyword search of the /directory, which no
 * longer exists (directory 82 now 404s).
 */

import type { BinAdapter } from './base';
import type { BinAddress, BinCollection } from '../types';
import { BROWSER_UA, normalisePostcode } from '../parsing';
import {
  acquireFirmstepSession,
  firmstepLookupHeaders,
  firmstepLookupUrl,
  firmstepRowsData,
  type FirmstepSession,
} from './_firmstep';

export const COVENTRY_GSS_CODE = 'E08000026';
const GSS_CODE = COVENTRY_GSS_CODE;
const PORTAL = 'https://myaccount.coventry.gov.uk';
const SERVICE = 'find_my_bin_day';
const ADDRESS_LOOKUP_ID = '61fa71ad65026';
const COLLECTION_LOOKUP_ID = '6a675c200be8f';

async function runLookup(
  session: FirmstepSession,
  lookupId: string,
  fields: Record<string, string>,
): Promise<string | null> {
  const formValues = {
    'Section 1': Object.fromEntries(
      Object.entries(fields).map(([k, v]) => [k, { value: v }]),
    ),
  };
  const res = await fetch(firmstepLookupUrl(PORTAL, lookupId, session), {
    method: 'POST',
    headers: { ...firmstepLookupHeaders(PORTAL, SERVICE, session), 'User-Agent': BROWSER_UA },
    body: JSON.stringify({ formValues }),
  }).catch(() => null);
  if (!res || !res.ok) {
    console.error(`[coventry:${GSS_CODE}] runLookup ${lookupId} HTTP ${res?.status ?? 'error'}`);
    return null;
  }
  return res.text().catch(() => null);
}

export function parseCoventryAddresses(text: string, postcode: string): BinAddress[] {
  const rows = firmstepRowsData(text);
  const out: BinAddress[] = [];
  for (const [key, row] of Object.entries(rows)) {
    const uprn = String(row.uprn ?? '').trim() || (/^\d+$/.test(key) ? key : '');
    const display = String(row.display ?? '').replace(/\s+/g, ' ').trim();
    if (uprn && display) out.push({ uprn, display, postcode });
  }
  return out;
}

const BARTEC_FIELDS: Array<[string, BinCollection['bin_type'], string, BinCollection['frequency'], string]> = [
  ['Bartec_Refuse_Date', 'general', 'green', 'fortnightly', 'Green-lidded (rubbish) bin'],
  ['Bartec_Recycling_Date', 'recycling', 'blue', 'fortnightly', 'Blue-lidded (recycling) bin'],
  ['Bartec_Garden_Date', 'garden', 'brown', 'fortnightly', 'Brown-lidded (garden) bin'],
  ['Bartec_Food_Date', 'food', 'unknown', 'weekly', 'Food waste bin'],
];

/** Parse the collection lookup → { collections, calendarUrl }. */
export function parseCoventryBartec(text: string): { collections: BinCollection[]; calendarUrl: string | null } {
  const row = firmstepRowsData(text)['0'] ?? {};
  const collections: BinCollection[] = [];
  for (const [field, bin_type, colour, frequency, notes] of BARTEC_FIELDS) {
    const m = String(row[field] ?? '').match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (!m || m[1] === '0001') continue;
    collections.push({ bin_type, date: `${m[1]}-${m[2]}-${m[3]}`, colour, frequency, notes });
  }
  const link = String(row.Link_Calendar ?? '').trim();
  const calendarUrl = /^https:\/\/www\.coventry\.gov\.uk\/[A-Za-z0-9/_-]+$/.test(link) ? link : null;
  return { collections, calendarUrl };
}

async function newSession(): Promise<FirmstepSession | null> {
  const session = await acquireFirmstepSession(PORTAL, SERVICE);
  if (!session) console.error(`[coventry:${GSS_CODE}] could not acquire auth-session`);
  return session;
}

export const coventryAdapter: BinAdapter = {
  async lookupAddresses(postcode: string): Promise<BinAddress[]> {
    const pc = normalisePostcode(postcode);
    const session = await newSession();
    if (!session) return [];
    const text = await runLookup(session, ADDRESS_LOOKUP_ID, { AddressSearch: pc });
    return text ? parseCoventryAddresses(text, pc) : [];
  },

  async getCollections(address: BinAddress): Promise<BinCollection[]> {
    const session = await newSession();
    if (!session) return [];
    const text = await runLookup(session, COLLECTION_LOOKUP_ID, { Address_UPRN: address.uprn });
    if (!text) return [];
    return parseCoventryBartec(text).collections
      .sort((x, y) => x.date.localeCompare(y.date));
  },
};
