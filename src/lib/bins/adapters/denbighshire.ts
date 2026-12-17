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

interface DenbighshireAddress { uprn: string; address: string }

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
  const m = raw.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  return m ? `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}` : null;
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

const sessionImpl = sessionFlowAdapter<DenbighshireSession>({
  gss_code: GSS_CODE,
  acquireSession,

  addressUrl: (postcode) =>
    `${API_BASE}/Calendar/addresses/${encodeURIComponent(postcode.replace(/\s+/g, ''))}`,
  addressRequestInit: (_postcode, session) => ({
    headers: {
      'Content-Type': 'application/json',
      'X-CSRF-TOKEN': session.csrf,
      'Referer': `${API_BASE}/`,
    },
  }),
  parseAddresses: (text, postcode): BinAddress[] => {
    let data: DenbighshireAddress[];
    try { data = JSON.parse(text) as DenbighshireAddress[]; } catch { return []; }
    if (!Array.isArray(data)) return [];
    return data.map(a => ({ uprn: a.uprn, display: a.address, postcode }));
  },

  collectionUrl: (address) => `${API_BASE}/Calendar/${encodeURIComponent(address.uprn)}`,
  collectionRequestInit: (_address, session) => ({
    headers: {
      'Content-Type': 'application/json',
      'X-CSRF-TOKEN': session.csrf,
      'Referer': `${API_BASE}/`,
    },
  }),
  parseCollections: (text): BinCollection[] => {
    let data: DenbighshireCalendar;
    try { data = JSON.parse(text) as DenbighshireCalendar; } catch { return []; }

    const out: BinCollection[] = [];
    for (const field of CALENDAR_FIELDS) {
      const raw = data[field.key] as string;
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
