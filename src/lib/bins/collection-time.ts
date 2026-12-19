import {paperWindow} from './boston-holidays';
import {exeterGardenPause} from './exeter-garden';
/**
 * Calendar and cache-freshness rules for bin collections.
 *
 * Collection dates from council adapters are calendar days ("2027-01-05"),
 * not instants. They are always interpreted as Europe/London days, whatever
 * time zone the visitor's device is in, so a phone set to US time still sees
 * "Tuesday 5 January" and the right today/tomorrow badge.
 *
 * Pure functions only; every "now" is passed in so tests can fix the clock.
 */

import {fulhamDate} from './fulham-holidays';
import { haveringRounds } from './havering-rounds';
import { somersetEvent } from './somerset-notice';
import type { BinCollection, CollectionWindow } from './types';

export const UK_TIME_ZONE = 'Europe/London';

/**
 * Generic put-out-by time. No council-specific cutoff is recorded yet, so
 * this is the common "out by 7am" rule; copy must present it as a general
 * guide, not as the council's own deadline.
 */
export const DEFAULT_PUT_OUT_BY_MINUTES = 7 * 60;

const DAY_MS = 86_400_000;

// ── Calendar days ─────────────────────────────────────────────────────────────

const londonParts = new Intl.DateTimeFormat('en-GB', {
  timeZone: UK_TIME_ZONE,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
});

function partsOf(now: Date): Record<string, number> {
  const out: Record<string, number> = {};
  for (const p of londonParts.formatToParts(now)) {
    if (p.type !== 'literal') out[p.type] = Number(p.value);
  }
  return out;
}

/** The Europe/London calendar day for an instant, as YYYY-MM-DD. */
export function londonDateKey(now: Date): string {
  const p = partsOf(now);
  return `${p.year}-${String(p.month).padStart(2, '0')}-${String(p.day).padStart(2, '0')}`;
}

/** Minutes since midnight on the Europe/London wall clock. */
export function londonMinutesOfDay(now: Date): number {
  const p = partsOf(now);
  return p.hour * 60 + p.minute;
}

/**
 * Normalise an adapter date to a calendar-day key. Accepts "YYYY-MM-DD" and
 * ISO strings that start with one ("2027-01-05T00:00:00Z" is still the 5th:
 * adapters emit date-only values, so the date part is the council's day).
 * Returns null for anything else rather than guessing.
 */
export function collectionDateKey(date: string): string | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(date.trim());
  if (!m) return null;
  const [, y, mo, d] = m;
  const utc = new Date(Date.UTC(Number(y), Number(mo) - 1, Number(d)));
  // Reject impossible days such as 2027-02-30.
  if (utc.getUTCMonth() !== Number(mo) - 1 || utc.getUTCDate() !== Number(d)) return null;
  return `${y}-${mo}-${d}`;
}

function keyToUtcMs(key: string): number {
  const [y, m, d] = key.split('-').map(Number);
  return Date.UTC(y, m - 1, d);
}

/** Whole calendar days from `fromKey` to `toKey`. Unaffected by clock changes. */
export function daysBetween(fromKey: string, toKey: string): number {
  return Math.round((keyToUtcMs(toKey) - keyToUtcMs(fromKey)) / DAY_MS);
}

/** "Tuesday 5 January", independent of the device's time zone. */
export function formatCollectionDate(key: string): string {
  return new Date(keyToUtcMs(key)).toLocaleDateString('en-GB', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    timeZone: 'UTC',
  });
}

// ── Status and cutoff ─────────────────────────────────────────────────────────

export type CollectionStatus =
  | 'past'
  | 'today-before-cutoff'
  | 'today-after-cutoff'
  | 'tomorrow'
  | 'upcoming';

export function collectionStatus(
  key: string,
  now: Date,
  putOutByMinutes: number = DEFAULT_PUT_OUT_BY_MINUTES,
): CollectionStatus {
  const diff = daysBetween(londonDateKey(now), key);
  if (diff < 0) return 'past';
  if (diff === 0) {
    return londonMinutesOfDay(now) < putOutByMinutes ? 'today-before-cutoff' : 'today-after-cutoff';
  }
  if (diff === 1) return 'tomorrow';
  return 'upcoming';
}

export interface CollectionDay {
  dateKey: string;
  collections: BinCollection[];
}

/**
 * Today-and-later collections grouped by London calendar day, soonest first.
 * Past days are dropped so a cached schedule never leads with a collection
 * that has already happened. Rows with unreadable dates are dropped too.
 */
export function upcomingCollectionDays(collections: BinCollection[], now: Date): CollectionDay[] {
  const today = londonDateKey(now);
  const byDay = new Map<string, BinCollection[]>();
  for (const c of collections) {
    const key = collectionDateKey(c.date);
    if (!key || key < today) continue;
    const list = byDay.get(key) ?? [];
    list.push(c);
    byDay.set(key, list);
  }
  return [...byDay.keys()].sort().map(dateKey => ({ dateKey, collections: byDay.get(dateKey)! }));
}

// ── Cache freshness ───────────────────────────────────────────────────────────

export const STANDARD_CACHE_TTL_MS = 7 * DAY_MS;
export const SHORT_CACHE_TTL_MS = 1 * DAY_MS;
/** Never fall back to a cached schedule older than this when the council fails. */
export const MAX_STALE_FALLBACK_MS = 14 * DAY_MS;
/** Collections this close are refreshed daily: that is where holiday changes bite. */
export const IMMINENT_DAYS = 3;

/**
 * Christmas and New Year is when councils most often move collections, and
 * revised dates are often published only days ahead. Covers 1 December to
 * 15 January inclusive.
 */
export function inHolidayChangeSeason(now: Date): boolean {
  const [, m, d] = londonDateKey(now).split('-').map(Number);
  return m === 12 || (m === 1 && d <= 15);
}

/**
 * How long a freshly fetched schedule may be served from cache.
 * Seven days normally; one day in the Christmas/New Year season or when the
 * next collection is within three days, so a council's revised bank-holiday
 * date reaches the visitor before the collection, not a week later.
 */
export function cacheTtlMs(collections: BinCollection[], now: Date): number {
  if (inHolidayChangeSeason(now)) return SHORT_CACHE_TTL_MS;
  const next = upcomingCollectionDays(collections, now)[0];
  if (!next || daysBetween(londonDateKey(now), next.dateKey) <= IMMINENT_DAYS) {
    return SHORT_CACHE_TTL_MS;
  }
  return STANDARD_CACHE_TTL_MS;
}

export interface CachedScheduleLike {
  schedule: BinCollection[];
  cached_at: string;
  expires_at: string;
}

/**
 * Whether a cached row can be served as current. The stored `expires_at` is
 * honoured, and the current policy is re-applied from `cached_at`, so rows
 * written with the old flat seven days (or by another writer) still shorten
 * in December or when a collection is imminent. A row with no upcoming
 * collections is never fresh.
 */
export function isCacheFresh(row: CachedScheduleLike, now: Date): boolean {
  const cachedAt = Date.parse(row.cached_at);
  const storedExpiry = Date.parse(row.expires_at);
  if (Number.isNaN(cachedAt) || Number.isNaN(storedExpiry)) return false;
  if (upcomingCollectionDays(row.schedule, now).length === 0) return false;
  const policyExpiry = cachedAt + cacheTtlMs(row.schedule, now);
  return now.getTime() < Math.min(storedExpiry, policyExpiry);
}

/**
 * Whether an expired row may stand in when the council's service fails.
 * Only recent rows that still have upcoming collections qualify, and the
 * response must be marked stale so the page can say so.
 */
export function canServeStale(row: CachedScheduleLike, now: Date): boolean {
  const cachedAt = Date.parse(row.cached_at);
  if (Number.isNaN(cachedAt)) return false;
  if (now.getTime() - cachedAt > MAX_STALE_FALLBACK_MS) return false;
  return upcomingCollectionDays(row.schedule, now).length > 0;
}

// The retired North Tyneside parser returned only unclassified dates,
// including rows that were public holiday warnings. Never serve those rows.
// https://www.highland.gov.uk/bins-recycling/festive-period-waste-recycling-collections
// The council supplies windows only. Never export a made-up day within one.
export function highlandRescheduled(day:string){
  return day==='2026-12-25' || day==='2027-01-01';
}

// The generic property feed includes visits cancelled in the festive notice.
// https://www.southend.gov.uk/christmasbinday
export function southendPaused(c:Pick<BinCollection,'date'|'bin_type'>) {
  return c.bin_type==='garden' && c.date>='2026-12-22' && c.date<='2027-01-11';
}

// Older Hyndburn responses used "monthly" for any 28–31 day gap.
// Recover the interval only from two known dates for the same container.
// Preserve the cache contents, expiry, visit order and date provenance.
function hyndburnIntervals(rows:BinCollection[]):BinCollection[]{
  if(!rows.some(c=>c.frequency==='monthly'))return rows;
  const confirmed=new Set<string>();
  for(const colour of ['blue','brown']){
    const dates=[...new Set(rows.filter(c=>c.bin_type==='recycling' && c.colour===colour)
      .map(c=>c.date))].sort();
    if(dates.length===2 && dates.every(d=>collectionDateKey(d)===d) && daysBetween(dates[0],dates[1])===28)
      confirmed.add(colour);
  }
  return rows.map(c=>c.frequency!=='monthly'?c:{
    ...c,frequency:c.bin_type==='recycling' && confirmed.has(c.colour)?'four-weekly':'unknown',
  });
}

// Single-day rows and two-day windows share the existing JSON cache.
// Never advertise the window start as a definite visit.
export function scheduleDates(code:string,rows:BinCollection[]){
  if(code==='E08000009') return {collections:rows.filter(c=>c.bin_type!=='other'||(c.date!=='2026-12-25' && c.date!=='2027-01-01'))};
  if(code==='E09000016') return {collections:haveringRounds(rows)};
  if(code==='E07000120') return {collections:hyndburnIntervals(rows)};
  if(code==='E07000136' && rows.some(c=>c.windowEnd)){
    return {collections:rows.filter(c=>!c.windowEnd),collectionWindows:[paperWindow]};
  }
  if(code!=='S12000036') return {collections:rows};
  const windows=new Map<string,CollectionWindow>();
  for(const row of rows){
    if(!row.windowEnd) continue;
    const value=windows.get(row.date)??{first:row.date,second:row.windowEnd,services:[] as string[]};
    const label=row.notes??row.bin_type;
    if(!value.services.includes(label)) value.services.push(label);
    windows.set(row.date,value);
  }
  return {collections:rows.filter(r=>!r.windowEnd),collectionWindows:[...windows.values()]};
}

export function obsoleteSchedule(code: string, dates: BinCollection[]): boolean {
  if(['E08000018','S12000034','S12000020','E06000050','E06000022','W06000002'].includes(code))return dates.some(c=>c.dateSource!=='council');
  if(code==='E06000060' && dates.some(c=>(c.dateSource==='estimate'||c.dateSource==='holiday') && !c.bucksArea))return true;
  if(code==='E07000080')return dates.some(d=>d.bin_type==='recycling' && d.dateSource==='holiday' &&
    d.date>='2026-12-21' && d.date<='2026-12-31' && !dates.some(f=>f.date===d.date && f.bin_type==='food'));
  if(code==='E06000017')return dates.some(d=>d.bin_type==='garden'
    ? d.dateSource!=='estimate' || d.date<'2027-02-15' || d.date>'2027-03-31'
    : d.dateSource!=='calendar' && d.dateSource!=='holiday');
  if(code==='E07000071') return dates.some(d=>d.dateSource!=='calendar');
  if(code==='N09000004' && dates.some(d=>d.dateSource==='estimate'))return true;
  if(code==='S12000036' || code==='N09000004') return dates.some(d=>!d.dateSource || d.date==='2026-12-25' || d.date==='2027-01-01');
  if(code==='E09000033') return dates.some(d=>!d.dateSource || !Array.isArray(d.collectionTimes));
  if(code==='E09000030') return dates.some(d=>d.dateSource!=='estimate' && d.dateSource!=='council' && d.dateSource!=='holiday');
  if(code==='E07000041' && dates.some(c=>c.bin_type==='garden' && exeterGardenPause(c.date)))return true;
  if(code==='E09000013' && dates.some(d=>fulhamDate(d.date)!==d.date ||
    (d.dateSource==='holiday' && d.date==='2026-12-27' && !d.usualDate)))return true;
  if(['S12000045','S12000010','S12000006','E07000208','E09000011','E09000013','E09000017','E09000019','E09000023','E06000053','E06000046','E06000060','E07000090'].includes(code)) return dates.some(d=>!d.dateSource);
  if(code==='E06000066') return dates.some(d=>somersetEvent(d)!==d);
  if(code==='E06000033') return dates.some(southendPaused);
  if(['E07000095','E07000147','E07000132','S12000027','S12000023','E06000030','W06000024','E09000012','E06000011','E07000041','W06000014','E08000035'].includes(code)) return dates.some(d=>!d.dateSource);
  if(code==='N09000003') return dates.some(d=>d.dateSource!=='council' && d.dateSource!=='holiday');
  if(code==='E07000126') return dates.some(d=>d.date==='2026-12-25' || d.date==='2027-01-01' ||
    (d.bin_type==='garden' && d.date>'2026-12-18' && d.date<'2027-01-18'));
  if(code==='E07000092') return dates.some(d=>d.date>='2026-12-25' && d.date<='2027-01-08' && !d.notes?.startsWith('Festive calendar · '));
  if (code === 'E09000018') return dates.some(d=>/^(RecyclingGreen|RecyclingRed|Unknown)$/i.test(d.notes??''));
  if (code === 'S12000048') return dates.some(d=>/^(Glass recycling|Dry mixed recycling)/.test(d.notes??''));
  if (code === 'S12000017') return dates.some(d=>highlandRescheduled(d.date));
  if (code === 'S12000038') return dates.some(d=>d.bin_type==='other' && /^(green|blue|brown)$/i.test(d.notes ?? ''));
  if (code === 'E06000031') return dates.some(d=>d.bin_type==='other' && ['green','black'].includes(d.colour));
  return code === 'E08000022' && dates.length > 0 && dates.every(d => d.bin_type === 'other');
}
