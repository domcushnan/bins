/**
 * Eastbourne Borough Council (E07000061) and Lewes District Council
 * (E07000063) bin day adapters.
 *
 * Both councils share one waste service, and its collection-day finder lives
 * on environmentfirst.co.uk. It is a plain PHP site, no session needed:
 *
 *   1. POST /results.php  (form: postcode, property_no, property_name, street)
 *        → an HTML table, one row per property, each with a
 *          "house.php?uprn={uprn}" details link. No match shows
 *          "Sorry, we couldn't find your property".
 *   2. GET  /house.php?uprn={uprn}
 *        → "Your next rubbish collection day is: <strong>Friday 18th
 *          December 2026</strong>" (and the same for recycling), plus links to
 *          calendar downloads under /downloads/... .ics for the round
 *          (refuse/recycling, and garden waste for subscribers).
 *   3. GET  each linked .ics file. Events are fortnightly RRULEs (WEEKLY,
 *        INTERVAL=2, UNTIL) or single dates, which we expand ourselves.
 *
 * The "next" dates on the page are authoritative for the coming collection;
 * calendar dates for a stream are only added after that stream's next date,
 * so a holiday change shown on the page isn't contradicted by the calendar.
 * Food waste goes out with both refuse and recycling, so each of those
 * collections also yields a food entry.
 */

import type { BinAdapter } from './base';
import type { BinAddress, BinCollection } from '../types';
import { londonDateKey } from '../collection-time';
import {
  assertNotBlocked,
  dedupeCollections,
  inferColour,
  normalisePostcode,
  parseUkDate,
  redactUrl,
  safeFetch,
} from '../parsing';

const BASE = 'https://environmentfirst.co.uk';
const RESULTS_URL = `${BASE}/results.php`;
const HOUSE_URL = `${BASE}/house.php`;
const TAG = 'environment-first';
/** Calendar dates further ahead than this are dropped. */
const HORIZON_DAYS = 120;
const DAY_MS = 24 * 60 * 60 * 1000;

type Stream = 'general' | 'recycling' | 'garden';

// ── Parsing ──────────────────────────────────────────────────────────────────

function decode(s: string): string {
  return s
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/\s+/g, ' ')
    .trim();
}

const compact = (pc: string) => pc.replace(/\s+/g, '').toUpperCase();

/**
 * Addresses from the results page. Returns null when the page is neither a
 * result table nor the "couldn't find your property" message.
 */
export function parseResultsPage(html: string, postcode: string): BinAddress[] | null {
  if (/couldn.t find your property/i.test(html)) return [];
  if (!/Your results/i.test(html) || !/<table/i.test(html)) return null;

  const out: BinAddress[] = [];
  const seen = new Set<string>();
  const rowRe = /<tr[^>]*>([\s\S]*?)<\/tr>/gi;
  let row: RegExpExecArray | null;
  while ((row = rowRe.exec(html))) {
    const link = /house\.php\?uprn=(\d+)/i.exec(row[1]);
    if (!link) continue;
    const cells = [...row[1].matchAll(/<td[^>]*>([\s\S]*?)<\/td>/gi)].map(m => decode(m[1]));
    // Prefix, name, number, line 1, line 2, postcode, link.
    const rowPostcode = cells[5] ?? '';
    if (rowPostcode && compact(rowPostcode) !== compact(postcode)) continue;
    const [prefix = '', name = '', number = '', line1 = '', line2 = ''] = cells;
    const first = [prefix, name].filter(Boolean).join(' ');
    const street = [number, line1].filter(Boolean).join(' ');
    const display = [first, street, line2].filter(Boolean).join(', ');
    const uprn = link[1];
    if (!display || seen.has(uprn)) continue;
    seen.add(uprn);
    out.push({ uprn, display, postcode: rowPostcode ? normalisePostcode(rowPostcode) : postcode });
  }
  return out;
}

export interface HousePage {
  /** The page's "next collection" date per stream. */
  next: Partial<Record<Stream, string>>;
  /** Absolute URLs of the linked .ics calendars. */
  calendars: string[];
}

function streamFor(text: string): Stream | null {
  if (/garden/i.test(text)) return 'garden';
  if (/recycl/i.test(text)) return 'recycling';
  if (/refuse|rubbish|general|residual/i.test(text)) return 'general';
  return null;
}

/** Null when the page doesn't look like a property's collection details. */
export function parseHousePage(html: string, now: Date = new Date()): HousePage | null {
  const next: HousePage['next'] = {};
  const re = /Your next ([a-z ]+?) collection day is:\s*<strong>([^<]+)<\/strong>/gi;
  let m: RegExpExecArray | null;
  while ((m = re.exec(html))) {
    const stream = streamFor(m[1]);
    const date = parseUkDate(decode(m[2]), now);
    if (stream && date && !next[stream]) next[stream] = date;
  }
  const calendars = [
    ...new Set([...html.matchAll(/href="([^"]+\.ics)"/gi)].map(x => new URL(x[1], `${BASE}/`).toString())),
  ];
  if (!Object.keys(next).length && !calendars.length && !/collection details/i.test(html)) return null;
  return { next, calendars: calendars.filter(link=>{
    const url=new URL(link);
    return url.origin===BASE && url.pathname.startsWith('/downloads/') && !url.username && !url.password;
  }) };
}

export interface CalendarEvent {
  summary: string;
  dates: string[];
}

function ymd(raw: string): string | null {
  const m = /^(\d{4})(\d{2})(\d{2})/.exec(raw);
  return m ? `${m[1]}-${m[2]}-${m[3]}` : null;
}

const toUtc = (iso: string) => Date.UTC(+iso.slice(0, 4), +iso.slice(5, 7) - 1, +iso.slice(8, 10));
const fromUtc = (ms: number) => new Date(ms).toISOString().slice(0, 10);

/**
 * Expand the VEVENTs of an .ics file into dates. Handles single-day events
 * and DAILY/WEEKLY recurrences with INTERVAL, UNTIL, COUNT and EXDATE,
 * which is all these calendars use. Dates past `until` are not generated.
 */
export function expandCalendar(ics: string, until: string): CalendarEvent[] {
  const text = ics.replace(/\r?\n[ \t]/g, '');
  const events: CalendarEvent[] = [];
  for (const block of text.split(/BEGIN:VEVENT/).slice(1)) {
    const body = block.split(/END:VEVENT/)[0];
    const prop = (name: string) =>
      new RegExp(`^${name}(?:;[^:\\r\\n]*)?:(.*)$`, 'mi').exec(body)?.[1].trim() ?? '';
    const start = ymd(prop('DTSTART'));
    const summary = prop('SUMMARY').replace(/\\,/g, ',');
    if (!start || !summary) continue;

    const excluded = new Set<string>();
    for (const ex of body.matchAll(/^EXDATE(?:;[^:\r\n]*)?:(.*)$/gim)) {
      for (const v of ex[1].split(',')) {
        const d = ymd(v.trim());
        if (d) excluded.add(d);
      }
    }

    const dates: string[] = [];
    const rule = prop('RRULE');
    if (!rule) {
      if (start > until) continue;
      dates.push(start);
    } else {
      const parts = Object.fromEntries(
        rule.split(';').map(p => p.split('=') as [string, string]),
      ) as Record<string, string>;
      const step = parts.FREQ === 'DAILY' ? 1 : parts.FREQ === 'WEEKLY' ? 7 : 0;
      if (!step) continue; // Other frequencies don't occur in these feeds.
      // Only expand rules whose weekday agrees with the anchor.
      if (parts.BYDAY && parts.BYDAY !== ['SU','MO','TU','WE','TH','FR','SA'][new Date(start).getUTCDay()]) continue;
      if (Object.keys(parts).some(k=>!['FREQ','INTERVAL','BYDAY','COUNT','UNTIL'].includes(k))) continue;
      const interval = Math.max(1, Number(parts.INTERVAL) || 1);
      const ruleEnd = parts.UNTIL ? ymd(parts.UNTIL) : null;
      const last = ruleEnd && ruleEnd < until ? ruleEnd : until;
      const count = parts.COUNT ? Number(parts.COUNT) : Infinity;
      let n = 0;
      for (let t = toUtc(start); n < count; t += step * interval * DAY_MS, n++) {
        const d = fromUtc(t);
        if (d > last) break;
        dates.push(d);
      }
    }
    events.push({ summary, dates: dates.filter(d => !excluded.has(d)) });
  }
  return events;
}

function entry(bin_type: BinCollection['bin_type'], date: string, notes: string): BinCollection {
  return { bin_type, date, colour: inferColour(notes), frequency: bin_type === 'food' ? 'weekly' : 'fortnightly', notes };
}

const LABEL: Record<Stream, string> = {
  general: 'Refuse',
  recycling: 'Recycling',
  garden: 'Garden waste',
};

/** Combine the page's next dates with calendar dates into a schedule. */
export function buildCollections(
  page: HousePage,
  calendars: CalendarEvent[][],
  now: Date = new Date(),
): BinCollection[] {
  const today = londonDateKey(now);
  const out: BinCollection[] = [];
  const add = (stream: Stream, date: string, withFood: boolean, dateSource:'council'|'calendar') => {
    if (date < today) return;
    out.push({...entry(stream, date, LABEL[stream]),dateSource});
    if (withFood) out.push({...entry('food', date, 'Food waste'),dateSource:'calendar'});
  };

  for (const [stream, date] of Object.entries(page.next) as [Stream, string][]) {
    const withFood=calendars.some(events=>events.some(e=>streamFor(e.summary)===stream &&
      /food/i.test(e.summary) && e.dates.includes(date)));
    add(stream, date, withFood, 'council');
  }
  for (const events of calendars) {
    for (const ev of events) {
      const stream = streamFor(ev.summary);
      if (!stream) continue;
      const after = page.next[stream];
      const withFood = /food/i.test(ev.summary);
      for (const d of ev.dates) {
        if (after && d <= after) continue;
        add(stream, d, withFood, 'calendar');
      }
    }
  }
  return dedupeCollections(out).sort(
    (a, b) => a.date.localeCompare(b.date) || a.bin_type.localeCompare(b.bin_type),
  );
}

// ── Network ──────────────────────────────────────────────────────────────────

async function lookupAddresses(rawPostcode: string, council: string): Promise<BinAddress[]> {
  const postcode = normalisePostcode(rawPostcode);
  const res = await safeFetch(RESULTS_URL, {
    method: 'POST',
    tag: TAG,
    headers: { 'Content-Type': 'application/x-www-form-urlencoded', Referer: `${BASE}/` },
    body: new URLSearchParams({ property_no: '', property_name: '', street: '', postcode }).toString(),
  });
  const body = res ? await res.text() : null;
  assertNotBlocked(res, body, council);
  if (!res!.ok) throw new Error(`${council}: address lookup HTTP ${res!.status} (${redactUrl(RESULTS_URL)})`);
  const addresses = parseResultsPage(body ?? '', postcode);
  if (!addresses) throw new Error(`${council}: unexpected address lookup page`);
  return addresses;
}

async function getCollections(address: BinAddress, council: string): Promise<BinCollection[]> {
  const uprn = String(address.uprn).trim();
  if (!/^\d+$/.test(uprn)) throw new Error(`${council}: invalid UPRN`);
  const url = `${HOUSE_URL}?uprn=${uprn}`;
  const res = await safeFetch(url, { tag: TAG });
  if (!res) throw new Error(`${council}: collection page did not answer`);
  if (!res.ok) throw new Error(`${council}: collection page HTTP ${res.status} (${redactUrl(url)})`);
  const now = new Date();
  const page = parseHousePage(await res.text(), now);
  if (!page) throw new Error(`${council}: unexpected collection page`);

  const until = fromUtc(toUtc(londonDateKey(now)) + HORIZON_DAYS * DAY_MS);
  const calendars: CalendarEvent[][] = [];
  for (const cal of page.calendars) {
    const r = await safeFetch(cal, { tag: TAG });
    // The page's next dates still stand if a calendar file is unavailable.
    if (!r || !r.ok) {
      console.warn(`[${TAG}] calendar unavailable: ${r?.status ?? 'no answer'} ${redactUrl(cal)}`);
      if (r && [401,403,429].includes(r.status)) break;
      continue;
    }
    const text = await r.text();
    if (!/BEGIN:VCALENDAR/.test(text)) continue;
    calendars.push(expandCalendar(text, until));
  }
  return buildCollections(page, calendars, now);
}

export const eastbourneAdapter: BinAdapter = {
  lookupAddresses: (postcode: string) => lookupAddresses(postcode, 'Eastbourne'),
  getCollections: (address: BinAddress) => getCollections(address, 'Eastbourne'),
};

export const lewesAdapter: BinAdapter = {
  lookupAddresses: (postcode: string) => lookupAddresses(postcode, 'Lewes'),
  getCollections: (address: BinAddress) => getCollections(address, 'Lewes'),
};

export const EASTBOURNE_GSS_CODE = 'E07000061';
export const LEWES_GSS_CODE = 'E07000063';
