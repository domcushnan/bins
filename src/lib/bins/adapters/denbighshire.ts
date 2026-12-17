/**
 * Denbighshire County Council (Sir Ddinbych) bin day adapter.
 * GSS: W06000004
 *
 * Simple CSRF flow on refusecalendarapi.denbighshire.gov.uk:
 *   1. GET /Csrf/token → { token } — passed as X-CSRF-TOKEN header
 *   2. GET /Calendar/addresses/{pc-no-space} → [{ uprn, address }]
 *   3. GET /Calendar/{uprn} → { refuseDate, recyclingDate, gardenDate,
 *      ahpDate, tradeDate, tradeRefuseDate, tradeRecyclingDate }
 *
 * Migrated via sessionFlowAdapter; the "session" is just the CSRF token.
 */

import type { BinAdapter } from './base';
import type { BinAddress, BinCollection } from '../types';
import { sessionFlowAdapter } from '../factories/session-flow';
import { parseUkDate } from '../parsing';

const GSS_CODE = 'W06000004';
const API_BASE = 'https://refusecalendarapi.denbighshire.gov.uk';

interface DenbighshireSession { csrf: string }

async function acquireSession(): Promise<DenbighshireSession | null> {
  const res = await fetch(`${API_BASE}/Csrf/token`, {
    headers: { 'Content-Type': 'application/json' },
  }).catch(() => null);
  if (!res || !res.ok) return null;
  try {
    const data = (await res.json()) as { token: string };
    return data.token ? { csrf: data.token } : null;
  } catch {
    return null;
  }
}

interface DenbighshireAddress { uprn: string | number; address: string }

interface DenbighshireCalendar {
  refuseDate: string;
  recyclingDate: string;
  gardenDate: string;
  ahpDate: string;
  tradeDate: string;
  tradeRefuseDate: string;
  tradeRecyclingDate: string;
}

function parseDdMmYyyy(raw: string): string | null {
  if (!raw) return null;
  // Normally "dd/mm/yyyy"; tolerate a trailing time or an ISO date too.
  return parseUkDate(raw);
}

const CALENDAR_FIELDS: Array<{
  key: keyof DenbighshireCalendar;
  bin_type: BinCollection['bin_type'];
  colour: string;
  notes: string;
  frequency: BinCollection['frequency'];
}> = [
  { key: 'refuseDate',         bin_type: 'general',   colour: 'black',  notes: 'General refuse',          frequency: 'fortnightly' },
  { key: 'recyclingDate',      bin_type: 'recycling', colour: 'blue',   notes: 'Recycling (Trolibocs)',   frequency: 'weekly' },
  { key: 'gardenDate',         bin_type: 'garden',    colour: 'green',  notes: 'Garden waste',            frequency: 'fortnightly' },
  { key: 'ahpDate',            bin_type: 'other',     colour: 'unknown', notes: 'Assisted Household Pickup', frequency: 'unknown' },
  { key: 'tradeDate',          bin_type: 'other',     colour: 'unknown', notes: 'Trade waste',             frequency: 'unknown' },
  { key: 'tradeRefuseDate',    bin_type: 'general',   colour: 'unknown', notes: 'Trade refuse',            frequency: 'unknown' },
  { key: 'tradeRecyclingDate', bin_type: 'recycling', colour: 'unknown', notes: 'Trade recycling',         frequency: 'unknown' },
];

function apiHeaders(session: DenbighshireSession): Record<string, string> {
  return {
    'Content-Type': 'application/json',
    'X-CSRF-TOKEN': session.csrf,
    'Referer': `${API_BASE}/`,
  };
}

/** Parse the address-lookup JSON (`[{ uprn, address }]`). */
export function toAddresses(text: string, postcode: string): BinAddress[] {
  let data: unknown;
  try { data = JSON.parse(text); } catch { return []; }
  if (!Array.isArray(data)) return [];
  return (data as Array<Partial<DenbighshireAddress>>)
    .filter(a => a && a.uprn != null && String(a.uprn).trim() && typeof a.address === 'string' && a.address.trim())
    .map(a => ({ uprn: String(a.uprn).trim(), display: String(a.address).trim(), postcode }));
}

const sessionImpl = sessionFlowAdapter<DenbighshireSession>({
  gss_code: GSS_CODE,
  acquireSession,

  addressUrl: (postcode) =>
    `${API_BASE}/Calendar/addresses/${encodeURIComponent(postcode.replace(/\s+/g, ''))}`,
  addressRequestInit: (_postcode, session) => ({ headers: apiHeaders(session) }),
  // The council's own page sends the postcode exactly as typed (usually
  // "AA1 1AA"); this adapter has historically sent it without the space. Try
  // the compact form first, then the spaced form, before giving up.
  parseAddresses: async (text, postcode, session): Promise<BinAddress[]> => {
    const first = toAddresses(text, postcode);
    if (first.length > 0 || !/\s/.test(postcode)) return first;
    const res = await fetch(
      `${API_BASE}/Calendar/addresses/${encodeURIComponent(postcode)}`,
      { headers: apiHeaders(session) },
    ).catch(() => null);
    if (!res || !res.ok) return first;
    return toAddresses(await res.text(), postcode);
  },

  collectionUrl: (address) => `${API_BASE}/Calendar/${encodeURIComponent(address.uprn)}`,
  collectionRequestInit: (_address, session) => ({ headers: apiHeaders(session) }),
  parseCollections: (text): BinCollection[] => {
    let data: DenbighshireCalendar;
    try { data = JSON.parse(text) as DenbighshireCalendar; } catch { return []; }

    const out: BinCollection[] = [];
    for (const field of CALENDAR_FIELDS) {
      const raw = typeof data?.[field.key] === 'string' ? data[field.key].trim() : '';
      const iso = parseDdMmYyyy(raw);
      if (!iso) continue;
      out.push({
        bin_type: field.bin_type,
        date: iso,
        colour: field.colour,
        frequency: field.frequency,
        notes: field.notes,
      });
    }
    return out.sort((a, b) => a.date.localeCompare(b.date));
  },

  dedupe: false,
});

export const denbighshireAdapter: BinAdapter = sessionImpl;

export { GSS_CODE as DENBIGHSHIRE_GSS_CODE };
