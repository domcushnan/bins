/**
 * Trafford Metropolitan Borough Council bin day adapter.
 * GSS: E08000009
 *
 * The lookup moved from legacy.trafford.gov.uk to an ASP.NET MVC app at
 *   https://apps.trafford.gov.uk/bincollections/
 *
 * Flow (plain HTTP, no browser):
 *   POST /bincollections/ with Postcode={pc}. The response HTML embeds every
 *   property for the postcode as a JSON literal:
 *     const collectionData = JSON.parse("[{\"Id\":\"…\",\"Address\":\"…\",
 *       \"Collections\":[{\"CollectionDay\":\"Thursday\",
 *       \"CalendarLink\":\"…/OTP Bin Calendar 2026-27 THUR-A.pdf\", …}]}]");
 *
 * The council only publishes the collection weekday per property; which bin
 * goes out on which week is in a round PDF calendar. We therefore return the
 * next few occurrences of the collection day as bin_type "other" with the
 * calendar link in the notes.
 */

import {londonDateKey} from '../collection-time';
import type { BinAddress, BinCollection, TraffordRound } from '../types';
import type { BinAdapter } from './base';
import { safeFetch, normalisePostcode } from '../parsing';

const GSS_CODE = 'E08000009';
const BASE_URL = 'https://apps.trafford.gov.uk/bincollections/';
const TAG = 'TraffordAdapter';
const WEEKS_AHEAD = 4;

interface TraffordCollection {
  Description?: string | null;
  CollectionDay?: string | null;
  CalendarLink?: string | null;
  CalendarLinkText?: string | null;
  ExtraInformation?: string | null;
}

interface TraffordProperty {
  Id: string;
  Address: string;
  Collections?: TraffordCollection[] | null;
}

/** Extract the embedded collectionData JSON from the search response. */
export function parseCollectionData(html: string): TraffordProperty[] {
  const m = html.match(/collectionData\s*=\s*JSON\.parse\(\s*("(?:[^"\\]|\\.)*")\s*\)/);
  if (!m) return [];
  try {
    const inner = JSON.parse(m[1]) as string;
    const data = JSON.parse(inner) as unknown;
    return Array.isArray(data) ? (data as TraffordProperty[]) : [];
  } catch {
    return [];
  }
}

const WEEKDAYS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];

/** Next `count` dates (today inclusive) falling on the named weekday. */
export function upcomingWeekdays(dayName: string, count: number, now: Date = new Date()): string[] {
  const target = WEEKDAYS.indexOf(dayName.trim().toLowerCase());
  if (target < 0) return [];
  const start = new Date(londonDateKey(now));
  start.setUTCDate(start.getUTCDate() + ((target - start.getUTCDay() + 7) % 7));
  const out: string[] = [];
  for (let i = 0; out.length < count; i++) {
    const d = new Date(start);
    d.setUTCDate(start.getUTCDate() + i * 7);
    const day=d.toISOString().slice(0,10);
    if(day!=='2026-12-25' && day!=='2027-01-01')out.push(day);
  }
  return out;
}

export function propertyToCollections(p: TraffordProperty, now: Date = new Date()): BinCollection[] {
  const out: BinCollection[] = [];
  for (const c of p.Collections ?? []) {
    if (!c.CollectionDay) continue;
    const notes = [
      `${c.CollectionDay} collection — bin type varies by week`,
      c.CalendarLink ? `see calendar: ${encodeURI(c.CalendarLink)}` : '',
      c.ExtraInformation ?? '',
    ].filter(Boolean).join('; ');
    for (const date of upcomingWeekdays(c.CollectionDay, WEEKS_AHEAD, now)) {
      out.push({ bin_type: 'other', date, colour: 'unknown', frequency: 'weekly', notes });
    }
  }
  return markRound(out,councilRound(p));
}

async function search(postcode: string): Promise<TraffordProperty[]> {
  const res = await safeFetch(BASE_URL, {
    method: 'POST',
    cache:'no-store',
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded',
      'Accept': 'text/html,application/xhtml+xml',
      'Referer': BASE_URL,
      'Origin': 'https://apps.trafford.gov.uk',
    },
    body: new URLSearchParams({ Postcode: postcode }).toString(),
    tag: TAG,
  });
  if (!res || !res.ok) {
    if (res) console.warn(`[${TAG}] HTTP ${res.status} for ${BASE_URL}`);
    return [];
  }
  const html = await res.text().catch(() => '');
  return parseCollectionData(html);
}

// Observed calendar names only. A round is per property and edition.
// Never fetch a PDF or derive a service from its letter.
const observed:Record<TraffordRound,string>={
  'MON-A':'monday','MON-B':'monday','TUE-A':'tuesday','TUE-B':'tuesday',
  'WED-A':'wednesday','WED-B':'wednesday','THUR-A':'thursday',
  'THUR-B':'thursday','FRI-A':'friday','FRI-B':'friday',
};
function validRound(day:string|null,value:unknown):TraffordRound|null{
  if(!day || typeof value!=='string' || !Object.hasOwn(observed,value))return null;
  const code=value as TraffordRound;
  return observed[code]===day?code:null;
}
function councilRound(p:TraffordProperty){
  if(p.Collections?.length!==1)return null;
  const link=p.Collections[0].CalendarLink;
  if(typeof link!=='string')return null;
  const code=/(?:^|\/)OTP Bin Calendar 2026-27 ([A-Z]{3,4}-[AB])\.pdf$/.exec(link.replaceAll('%20',' '))?.[1];
  return validRound(singleDay(p),code);
}
function markRound(rows:BinCollection[],round:TraffordRound|null){
  if(!round)return rows;
  return rows.map(r=>r.date<='2027-03-31'?{...r,traffordRound:round}:r);
}

// Do not cache arbitrary calendar links or resident-supplied round claims.
function singleDay(p:TraffordProperty){
  const days=new Set((p.Collections??[]).map(c=>c.CollectionDay?.trim().toLowerCase()));
  const [day]=days;
  return days.size===1 && day && WEEKDAYS.slice(1,6).includes(day)?day:null;
}

export function cachedTraffordDates(rows:BinAddress[]|null,selected:BinAddress,now:Date){
  const matches=rows?.filter(r=>r.uprn===selected.uprn);
  if(matches?.length!==1)return null;
  const row=matches[0];
  const day=row.traffordWeekday;
  if(!day || !WEEKDAYS.slice(1,6).includes(day) || row.display!==selected.display ||
    normalisePostcode(row.postcode)!==normalisePostcode(selected.postcode))return null;
  const dates=propertyToCollections({Id:row.uprn,Address:row.display,Collections:[{CollectionDay:day}]},now);
  return markRound(dates,validRound(day,row.traffordRound));
}

export async function lookupAddresses(postcode: string): Promise<BinAddress[]> {
  const pc = normalisePostcode(postcode);
  const props = await search(pc);
  return props
    .filter(p => p.Id && p.Address)
    .map(p => ({ uprn: String(p.Id), display: p.Address.trim(), postcode: pc, traffordWeekday: singleDay(p), traffordRound:councilRound(p), traffordRoundVersion:2 as const }));
}

export async function getCollections(address: BinAddress): Promise<BinCollection[]> {
  const props = await search(normalisePostcode(address.postcode));
  const match = props.find(p => String(p.Id) === address.uprn);
  return match ? propertyToCollections(match) : [];
}

export const traffordAdapter: BinAdapter = { lookupAddresses, getCollections };
export { GSS_CODE as TRAFFORD_GSS_CODE };
