/**
 * Rushmoor Borough Council bin day adapter.
 * GSS: E07000092
 *
 * The council's "Bin collection day finder" page calls two JSON endpoints on
 * www.rushmoor.gov.uk (Umbraco Web API):
 *
 *   1. GET /Umbraco/Api/AddressLookUpWorkAround/Get?searchText={postcode}
 *        → [{ uprn, fullAddress, postcode, … }]  (a free-text search, so rows
 *          are filtered to the searched postcode)
 *   2. GET /Umbraco/Api/BinLookUpWorkAround/Get?selectedAddress={uprn}
 *        → a JSON string holding
 *          { NextCollection: {…}, PreviousCollection: {…} }, each with
 *          RefuseCollectionBinDate, RecyclingCollectionDate,
 *          GardenWasteCollectionDate, FoodWasteCollectionDate (ISO date-times,
 *          null when not collected) plus matching *ExceptionMessage fields.
 *
 * Both blocks are read and past dates (London time) dropped, as the page does.
 * Colours follow the page's own icons: green rubbish bin, blue recycling bin,
 * brown garden bin, black food caddy.
 */

import type { BinAdapter } from './base';
import type { BinAddress, BinCollection } from '../types';
import { assertNotBlocked, dedupeCollections, normalisePostcode, redactUrl, safeFetch } from '../parsing';
import { londonToday } from './_localgov-strict';

const GSS_CODE = 'E07000092';
const BASE = 'https://www.rushmoor.gov.uk/Umbraco/Api';
const TAG = 'Rushmoor';

export interface RushmoorAddressRow {
  uprn?: string | number | null;
  fullAddress?: string | null;
  postcode?: string | null;
}

type Block = Record<string, unknown>;
export interface RushmoorBinResponse {
  NextCollection?: Block | null;
  PreviousCollection?: Block | null;
}

const STREAMS: ReadonlyArray<{
  dateKey: string;
  noteKey: string;
  bin_type: BinCollection['bin_type'];
  colour: string;
  label: string;
}> = [
  { dateKey: 'RefuseCollectionBinDate', noteKey: 'RefuseBinExceptionMessage', bin_type: 'general', colour: 'green', label: 'Rubbish' },
  { dateKey: 'RecyclingCollectionDate', noteKey: 'RecyclingExceptionMessage', bin_type: 'recycling', colour: 'blue', label: 'Recycling' },
  { dateKey: 'GardenWasteCollectionDate', noteKey: 'GardenWasteExceptionMessage', bin_type: 'garden', colour: 'brown', label: 'Garden waste (subscribers)' },
  { dateKey: 'FoodWasteCollectionDate', noteKey: 'FoodWasteExceptionMessage', bin_type: 'food', colour: 'black', label: 'Food waste' },
];

// ── Parsing ──────────────────────────────────────────────────────────────────

const compact = (s: string) => s.replace(/\s+/g, '').toUpperCase();

export function parseRushmoorAddresses(rows: unknown, postcode: string): BinAddress[] {
  if (!Array.isArray(rows)) throw new Error(`${TAG}: unexpected address response`);
  const want = compact(postcode);
  const out: BinAddress[] = [];
  const seen = new Set<string>();
  for (const row of rows as RushmoorAddressRow[]) {
    const uprn = row?.uprn === undefined || row?.uprn === null ? '' : String(row.uprn).trim();
    const display = (row?.fullAddress ?? '').replace(/\s+/g, ' ').trim();
    if (!/^\d+$/.test(uprn) || !display || seen.has(uprn)) continue;
    if (compact(row.postcode ?? '') !== want) continue;
    seen.add(uprn);
    out.push({ uprn, display, postcode });
  }
  return out;
}

// Both area calendars print the same exceptions. The address feed still
// lists nominal weekdays. https://www.rushmoor.gov.uk/bincalendarA and /bincalendarB
const festive:Record<string,string> = {
  '2026-12-25':'2026-12-28',
  '2026-12-28':'2026-12-29', '2026-12-29':'2026-12-30',
  '2026-12-30':'2026-12-31', '2026-12-31':'2027-01-02',
  '2027-01-01':'2027-01-04', '2027-01-04':'2027-01-05',
  '2027-01-05':'2027-01-06', '2027-01-06':'2027-01-07',
  '2027-01-07':'2027-01-08', '2027-01-08':'2027-01-09',
};

export function parseRushmoorCollections(body: RushmoorBinResponse, now: Date = new Date()): BinCollection[] {
  if (!body || typeof body !== 'object' || (!body.NextCollection && !body.PreviousCollection)) {
    throw new Error(`${TAG}: unexpected collection response`);
  }
  const today = londonToday(now);
  const out: BinCollection[] = [];
  const blocks = [body.NextCollection, body.PreviousCollection];
  // Do not shift a replacement day a second time if the feed starts
  // returning it. Check the weekday against the ordinary rounds.
  const ordinary = new Set<number>();
  const weekdays = new Set<number>();
  for(const block of blocks){
    for(const stream of STREAMS){
      const raw = block?.[stream.dateKey];
      if(typeof raw!=='string') continue;
      const day = raw.slice(0,10);
      weekdays.add(new Date(day).getUTCDay());
      if(day<'2026-12-25' || day>'2027-01-09') ordinary.add(new Date(day).getUTCDay());
    }
  }
  for (const block of blocks) {
    if (!block) continue;
    for (const s of STREAMS) {
      const raw = block[s.dateKey];
      const nominal = typeof raw === 'string' ? raw.slice(0, 10) : '';
      const replace = festive[nominal] && (nominal==='2026-12-25' || nominal==='2027-01-01' ||
        weekdays.size===1 || (ordinary.size===1 && ordinary.has(new Date(nominal).getUTCDay())));
      const date = replace ? festive[nominal] : nominal;
      if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || date < today) continue;
      const exception = typeof block[s.noteKey] === 'string' ? (block[s.noteKey] as string).trim() : '';
      out.push({
        bin_type: s.bin_type,
        date,
        colour: s.colour,
        frequency: 'unknown',
        notes: (date>='2026-12-25' && date<='2027-01-09' ? 'Festive calendar · ' : '') + (exception ? `${s.label}: ${exception}` : s.label),
      });
    }
  }
  return dedupeCollections(out).sort((a, b) => a.date.localeCompare(b.date));
}

// ── HTTP ─────────────────────────────────────────────────────────────────────

async function getJson(url: string): Promise<unknown> {
  const res = await safeFetch(url, { headers: { Accept: 'application/json' }, tag: TAG });
  const text = res ? await res.text() : null;
  assertNotBlocked(res, text, TAG);
  if (!res!.ok) throw new Error(`${TAG}: HTTP ${res!.status} from ${redactUrl(url)}`);
  try {
    const parsed: unknown = JSON.parse(text ?? '');
    // The collection endpoint returns its object as a JSON-encoded string.
    return typeof parsed === 'string' ? JSON.parse(parsed) : parsed;
  } catch {
    throw new Error(`${TAG}: non-JSON response from ${redactUrl(url)}`);
  }
}

export const rushmoorAdapter: BinAdapter = {
  async lookupAddresses(rawPostcode: string): Promise<BinAddress[]> {
    const postcode = normalisePostcode(rawPostcode);
    const url = `${BASE}/AddressLookUpWorkAround/Get?${new URLSearchParams({ searchText: postcode })}`;
    return parseRushmoorAddresses(await getJson(url), postcode);
  },

  async getCollections(address: BinAddress): Promise<BinCollection[]> {
    const uprn = String(address.uprn).trim();
    if (!/^\d+$/.test(uprn)) throw new Error(`${TAG}: invalid UPRN`);
    const url = `${BASE}/BinLookUpWorkAround/Get?${new URLSearchParams({ selectedAddress: uprn })}`;
    return parseRushmoorCollections((await getJson(url)) as RushmoorBinResponse);
  },
};

export { GSS_CODE as RUSHMOOR_GSS_CODE };
