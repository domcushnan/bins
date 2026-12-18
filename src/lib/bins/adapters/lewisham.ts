/**
 * London Borough of Lewisham bin day adapter.
 * GSS: E09000023
 *
 * The council's "find your collection day" page (lewisham.gov.uk) drives two
 * small JSON endpoints from its own script. Neither needs a session or token:
 *
 *   1. POST /api/AddressFinder?postcodeOrStreet={pc}&national=False
 *        → [{ Uprn, Title }]
 *   2. POST /api/roundsinformation?item={result-item-id}&uprn={uprn}
 *        → a JSON string holding an HTML fragment, one line per bin:
 *          "<strong>Refuse</strong> is collected <span>FORTNIGHTLY</span> on Monday."
 *          plus "Your next collection date is DD/MM/YYYY." when a fortnightly
 *          round applies.
 *
 * `item` is the id of the council's results component (the `data-item` on the
 * results page). It is fixed content, not per-visitor state.
 *
 * Lewisham publishes rounds (weekday + frequency), not a list of dates, so we
 * project the next few weeks from them. Weekly rounds land on the stated
 * weekday; fortnightly rounds step from the "next collection date" the council
 * gives. A fortnightly round without that date is left out rather than guessed.
 */

import {lewishamDays} from './_london-holidays';
import type { BinAdapter } from './base';
import type { BinAddress, BinCollection } from '../types';
import { dedupeCollections, normalisePostcode, parseUkDate, safeFetch } from '../parsing';

const GSS_CODE = 'E09000023';
const BASE = 'https://lewisham.gov.uk';
const ADDRESS_URL = `${BASE}/api/AddressFinder`;
const ROUNDS_URL = `${BASE}/api/roundsinformation`;
const RESULT_ITEM = '{23423835-d2a6-41b1-9637-29e5e8cc2df7}';
const REFERER = `${BASE}/myservices/recycling-and-rubbish/your-bins/collection`;
const TAG = 'lewisham';

/** How far ahead to project collections from the round pattern. */
const HORIZON_DAYS = 28;
const DAY_MS = 24 * 60 * 60 * 1000;

const WEEKDAYS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];

export interface LewishamAddressRow {
  Uprn?: string | number;
  Title?: string;
}

export interface LewishamRound {
  name: string;
  frequency: BinCollection['frequency'];
  /** 0 = Sunday … 6 = Saturday */
  weekday: number;
}

export interface LewishamRounds {
  rounds: LewishamRound[];
  /** ISO date of the next fortnightly collection, when the council gives one. */
  nextDate: string | null;
}

function htmlToText(html: string): string {
  return html
    .replace(/<br\s*\/?>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/\s+/g, ' ')
    .trim();
}

export function rowsToAddresses(rows: LewishamAddressRow[], postcode: string): BinAddress[] {
  const out: BinAddress[] = [];
  const seen = new Set<string>();
  for (const r of rows) {
    const uprn = r.Uprn === undefined || r.Uprn === null ? '' : String(r.Uprn).trim();
    if (!/^\d+$/.test(uprn) || seen.has(uprn)) continue;
    seen.add(uprn);
    out.push({ uprn, display: (r.Title ?? '').replace(/\s+/g, ' ').trim(), postcode });
  }
  return out;
}

function frequencyFrom(word: string): BinCollection['frequency'] {
  const w = word.toLowerCase();
  if (w === 'weekly') return 'weekly';
  if (w === 'fortnightly') return 'fortnightly';
  if (w === 'monthly') return 'monthly';
  return 'unknown';
}

/** Read the council's rounds fragment into bins + the next fortnightly date. */
export function parseRounds(html: string): LewishamRounds {
  const text = htmlToText(html);
  const rounds: LewishamRound[] = [];
  const re = /([A-Za-z][A-Za-z &/-]*?)\s+(?:is|are)\s+collected\s+([A-Za-z]+)\s+on\s+([A-Za-z]+)/gi;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text)) !== null) {
    const weekday = WEEKDAYS.indexOf(m[3].toLowerCase());
    if (weekday < 0) continue;
    rounds.push({ name: m[1].trim(), frequency: frequencyFrom(m[2]), weekday });
  }
  const next = /next\s+collection\s+date\s+is\s+(\d{1,2}\/\d{1,2}\/\d{4})/i.exec(text);
  return { rounds, nextDate: next ? parseUkDate(next[1]) : null };
}

function binTypeFor(name: string): BinCollection['bin_type'] {
  if (/food/i.test(name)) return 'food';
  if (/garden/i.test(name)) return 'garden';
  if (/recycl/i.test(name)) return 'recycling';
  if (/refuse|rubbish|general|residual/i.test(name)) return 'general';
  return 'other';
}

function colourFor(type: BinCollection['bin_type']): string {
  return type === 'general' ? 'black' : 'unknown';
}

/** Today's date in London as a UTC-midnight timestamp. */
function londonToday(now: Date): number {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Europe/London', year: 'numeric', month: 'numeric', day: 'numeric',
  }).formatToParts(now);
  const get = (t: string) => Number(parts.find(p => p.type === t)?.value);
  return Date.UTC(get('year'), get('month') - 1, get('day'));
}

function isoOf(ts: number): string {
  return new Date(ts).toISOString().slice(0, 10);
}

/** Project the rounds onto dates from today (London) to the horizon. */
export function roundsToCollections(
  { rounds, nextDate }: LewishamRounds,
  now: Date = new Date(),
  horizonDays: number = HORIZON_DAYS,
): BinCollection[] {
  const today = londonToday(now);
  const end = today + horizonDays * DAY_MS;
  const out: BinCollection[] = [];

  for (const round of rounds) {
    const bin_type = binTypeFor(round.name);
    const base = {
      bin_type,
      colour: colourFor(bin_type),
      frequency: round.frequency,
      notes: round.name,
    };

    let first: number;
    let step: number;
    if (round.frequency === 'weekly') {
      const offset = (round.weekday - new Date(today).getUTCDay() + 7) % 7;
      first = today + offset * DAY_MS;
      step = 7 * DAY_MS;
    } else if (round.frequency === 'fortnightly' && nextDate) {
      step = 14 * DAY_MS;
      first = Date.parse(`${nextDate}T00:00:00Z`);
      // Never invent visits before the council's next visit. An already
      // adjusted anchor belongs to the original round for later intervals.
      if(new Date(first).getUTCDay()!==round.weekday){
        const normal=Object.keys(lewishamDays).find(d=>lewishamDays[d]===nextDate && new Date(d).getUTCDay()===round.weekday);
        if(!normal) continue;
        first=Date.parse(normal);
      }
      while (first < today-DAY_MS) first += step;
    } else {
      // Monthly or fortnightly without an anchor date: we cannot place it.
      continue;
    }

    // Include New Year's Day delayed to Saturday, even on Saturday itself.
    if(round.frequency==='weekly') first-=step;
    for(let t=first;t<=end+2*DAY_MS;t+=step){
      const normal=isoOf(t);
      const date=lewishamDays[normal]??normal;
      if(date<isoOf(today)||date>isoOf(end)) continue;
      const direct=round.frequency==='fortnightly' && date===nextDate;
      out.push({...base,date,dateSource:direct?'council':lewishamDays[normal]?'holiday':'estimate'});
    }
  }

  return dedupeCollections(out).sort((a, b) => a.date.localeCompare(b.date));
}

async function postJson(url: string): Promise<unknown> {
  const res = await safeFetch(url, {
    method: 'POST',
    tag: TAG,
    headers: { Accept: 'application/json, text/javascript, */*', Referer: REFERER },
  });
  if (!res) throw new Error('Lewisham: request failed');
  if (!res.ok) throw new Error(`Lewisham: HTTP ${res.status}`);
  try {
    return await res.json();
  } catch {
    throw new Error('Lewisham: unexpected response');
  }
}

export const lewishamAdapter: BinAdapter = {
  async lookupAddresses(rawPostcode: string): Promise<BinAddress[]> {
    const postcode = normalisePostcode(rawPostcode);
    const qs = new URLSearchParams({ postcodeOrStreet: postcode, national: 'False' });
    const data = await postJson(`${ADDRESS_URL}?${qs}`);
    if (!Array.isArray(data)) throw new Error('Lewisham: unexpected address response');
    return rowsToAddresses(data as LewishamAddressRow[], postcode);
  },

  async getCollections(address: BinAddress): Promise<BinCollection[]> {
    const uprn = String(address.uprn).trim();
    if (!/^\d+$/.test(uprn)) throw new Error('Lewisham: invalid UPRN');
    const qs = new URLSearchParams({ item: RESULT_ITEM, uprn });
    const data = await postJson(`${ROUNDS_URL}?${qs}`);
    if (typeof data !== 'string') throw new Error('Lewisham: unexpected rounds response');
    return roundsToCollections(parseRounds(data));
  },
};

export { GSS_CODE as LEWISHAM_GSS_CODE };
