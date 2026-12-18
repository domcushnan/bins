/**
 * City of Edinburgh Council (S12000036) bin day adapter.
 *
 * Edinburgh publishes collection days per STREET, not per property, in two
 * Jadu directories on www.edinburgh.gov.uk:
 *   - 10251 "Recycling and waste bin collections": one record per street (or
 *     street section) with a calendar code such as "Tue_2", "Wed_1GTue_2"
 *     (glass box on a different day) or, for streets with communal bins,
 *     "Box collection day" (+ sometimes "General waste gull proof sack day").
 *   - 10248 "Food waste collections": one record per street with a weekday.
 * There is no postcode or UPRN search, so:
 *
 *   lookupAddresses(postcode)
 *     1. postcodes.io → postcode centroid.
 *     2. Photon (komoot's public OpenStreetMap geocoder) reverse search,
 *        layer=street → named streets within ~250 m, nearest first.
 *     3. Directory 10251 keyword search for each street; keep records whose
 *        title starts with the street name.
 *     → BinAddress per directory record: uprn = "<record id>/<slug>" (the
 *       record URL path; Jadu 404s without the slug), display = record title
 *       (street name, sometimes with a section/house-number qualifier).
 *
 *   getCollections(address)
 *     Fetch the record, read its calendar code / box day, find the street's
 *     food waste day, and generate dates (see edinburghSchedule).
 *
 * The calendar PDFs give a two-week cycle, overridden by festive notices. Weeks count from Monday 5 January 2026 (week 0):
 *   kerbside "<Day>_1": grey bin even weeks, green recycling bin odd weeks
 *   kerbside "<Day>_2": grey bin odd weeks,  green recycling bin even weeks
 *   glass box: same week as the green bin, unless the code has a separate
 *     "G<Day>_<n>" part, in which case it goes on that day in the weeks the
 *     grey bin goes for "_<n>" (Wed_1GTue_2 → glass Tue in odd weeks)
 *   box streets: glass box even weeks, mixed recycling box/sack odd weeks
 *   food waste: weekly
 * Letter suffixes ("Fri_1A") are treated as their base code.
 */

import type { BinAdapter } from './base';
import type { BinAddress, BinCollection } from '../types';
import { normalisePostcode, safeFetch } from '../parsing';

export const GSS_CODE = 'S12000036';
const SITE = 'https://www.edinburgh.gov.uk';
const KERBSIDE_DIRECTORY = '10251';
const FOOD_DIRECTORY = '10248';
const TAG = 'EdinburghAdapter';
/** Streets nearest the postcode centroid to try, and the search radius (km). */
const MAX_STREETS = 8;
const STREET_RADIUS_KM = 0.25;
/** Monday of cycle week 0 (from the 2026 calendars). */
const CYCLE_ANCHOR = Date.UTC(2026, 0, 5);
const HORIZON_DAYS = 42;
const DAY_MS = 86_400_000;

const WEEKDAYS: Record<string, number> = { mon: 0, tue: 1, wed: 2, thu: 3, fri: 4, sat: 5, sun: 6 };

// ── Parsing helpers (exported for tests) ──────────────────────────────────────

function text(html: string): string {
  return html
    .replace(/<[^>]+>/g, ' ')
    .replace(/&amp;/g, '&').replace(/&#0?39;|&apos;/g, "'").replace(/&quot;/g, '"').replace(/&nbsp;/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Directory search results → [{path: "<id>/<slug>", title}]. */
export function parseDirectoryResults(html: string): Array<{ path: string; title: string }> {
  const out: Array<{ path: string; title: string }> = [];
  for (const m of html.matchAll(/<a[^>]*href="(?:https:\/\/www\.edinburgh\.gov\.uk)?\/directory-record\/(\d+\/[^"/?#]+)"[^>]*>([\s\S]*?)<\/a>/gi)) {
    out.push({ path: m[1], title: text(m[2]) });
  }
  return out;
}

/** Directory record page → {heading: value} from its <dt>/<dd> pairs. */
export function parseRecordFields(html: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const m of html.matchAll(/<dt[^>]*>([\s\S]*?)<\/dt>\s*<dd[^>]*>([\s\S]*?)<\/dd>/gi)) {
    out[text(m[1]).toLowerCase()] = text(m[2]);
  }
  return out;
}

const normName = (s: string) =>
  s.toLowerCase().replace(/[’']/g, '').replace(/\bst\b\.?/g, 'saint').replace(/[^a-z0-9]+/g, ' ').trim();

/** Does a directory record title belong to this street? */
export function titleMatchesStreet(title: string, street: string): boolean {
  const t = normName(title);
  const s = normName(street);
  return !!s && (t === s || t.startsWith(`${s} `));
}

function weekday(token: string): number | null {
  const d = WEEKDAYS[token.slice(0, 3).toLowerCase()];
  return d === undefined ? null : d;
}

interface Stream { day: number; parity: 0 | 1 | null; bin_type: BinCollection['bin_type']; colour: string; notes: string }

/**
 * Turn a record's fields (+ food day) into weekday/parity streams.
 * parity null = weekly. Returns [] for a code it doesn't understand.
 */
export function edinburghStreams(fields: Record<string, string>, foodDay?: string | null): Stream[] {
  const streams: Stream[] = [];
  const code = fields['calendar code'];
  const kerb = code?.match(/^([A-Za-z]{3})[a-z]*_([12])[A-Za-z]?(?:\s*G\s*([A-Za-z]{3})[a-z]*_([12])[A-Za-z]?)?\b/);
  if (kerb) {
    const day = weekday(kerb[1]);
    const n = Number(kerb[2]);
    if (day !== null) {
      const grey = (n === 1 ? 0 : 1) as 0 | 1;
      const green = (1 - grey) as 0 | 1;
      streams.push({ day, parity: grey, bin_type: 'general', colour: 'grey', notes: 'Grey bin (non-recyclable waste)' });
      streams.push({ day, parity: green, bin_type: 'recycling', colour: 'green', notes: 'Green bin (mixed recycling)' });
      const glassDay = kerb[3] ? weekday(kerb[3]) : day;
      const glassParity = kerb[4] ? ((Number(kerb[4]) === 1 ? 0 : 1) as 0 | 1) : green;
      if (glassDay !== null) {
        streams.push({ day: glassDay, parity: glassParity, bin_type: 'glass', colour: 'blue', notes: 'Glass box' });
      }
    }
  } else if (fields['box collection day']) {
    const day = weekday(fields['box collection day']);
    if (day !== null) {
      streams.push({ day, parity: 0, bin_type: 'glass', colour: 'unknown', notes: 'Glass recycling box' });
      streams.push({ day, parity: 1, bin_type: 'recycling', colour: 'unknown', notes: 'Mixed recycling box or sack' });
    }
  }
  if (streams.length === 0) return [];
  const food = foodDay ? weekday(foodDay) : null;
  if (food !== null) {
    streams.push({ day: food, parity: null, bin_type: 'food', colour: 'grey', notes: 'Food waste caddy' });
  }
  return streams;
}

/** Expand streams into dated collections from `from` (UTC midnight) for HORIZON_DAYS. */
export function edinburghSchedule(streams: Stream[], from: Date): BinCollection[] {
  const start = Date.UTC(from.getUTCFullYear(), from.getUTCMonth(), from.getUTCDate());
  const out: BinCollection[] = [];
  // https://www.edinburgh.gov.uk/festivedates
  // Look back to the scheduled Friday when checking over the long weekend.
  for (let t = start - 3 * DAY_MS; t < start + HORIZON_DAYS * DAY_MS; t += DAY_MS) {
    const offset = Math.round((t - CYCLE_ANCHOR) / DAY_MS);
    const week = Math.floor(offset / 7);
    const dow = ((offset % 7) + 7) % 7;
    const parity = ((week % 2) + 2) % 2;
    for (const s of streams) {
      if (s.day !== dow) continue;
      if (s.parity !== null && s.parity !== parity) continue;
      const regular = new Date(t).toISOString().slice(0, 10);
      const holiday = regular === '2026-12-25' || regular === '2027-01-01';
      const food = s.bin_type === 'food';
      const boxOnly = (s.bin_type === 'recycling' || s.bin_type === 'glass') && s.colour === 'unknown';
      // Friday food goes on Monday. City-centre blue/red boxes and sacks move
      // to Saturday. Wheelie bins and kerbside glass have a two-day window.
      const window = holiday && !food && !boxOnly;
      const first = holiday ? t + (food ? 3 : boxOnly ? 1 : 2) * DAY_MS : t;
      if (first + (window ? DAY_MS : 0) < start || first >= start + HORIZON_DAYS * DAY_MS) continue;
      out.push({
        bin_type: s.bin_type,
        date: new Date(first).toISOString().slice(0, 10),
        ...(window ? {windowEnd:new Date(first + DAY_MS).toISOString().slice(0,10)} : {}),
        dateSource:holiday?'holiday':'estimate',
        colour: s.colour,
        frequency: s.parity === null ? 'weekly' : 'fortnightly',
        notes: s.notes,
      });
    }
  }
  return out.sort((a,b)=>a.date.localeCompare(b.date));
}

/** Today's date in Europe/London as a UTC-midnight Date. */
function londonToday(): Date {
  const [y, m, d] = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/London' })
    .format(new Date()).split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d));
}

// ── Network ───────────────────────────────────────────────────────────────────

async function getText(url: string): Promise<string | null> {
  const res = await safeFetch(url, { headers: { 'Accept': 'text/html' }, tag: TAG, timeoutMs: 10_000 });
  if (!res?.ok) return null;
  return res.text().catch(() => null);
}

async function searchDirectory(directoryId: string, keywords: string) {
  const html = await getText(
    `${SITE}/directory/search?directoryID=${directoryId}&keywords=${encodeURIComponent(keywords)}&search=Search`,
  );
  return html ? parseDirectoryResults(html) : [];
}

async function nearbyStreets(postcode: string): Promise<string[]> {
  const pio = await safeFetch(`https://api.postcodes.io/postcodes/${encodeURIComponent(postcode)}`, {
    tag: TAG, timeoutMs: 5_000,
  });
  if (!pio?.ok) return [];
  const loc = (await pio.json().catch(() => null)) as { result?: { latitude?: number; longitude?: number } } | null;
  const lat = loc?.result?.latitude;
  const lon = loc?.result?.longitude;
  if (typeof lat !== 'number' || typeof lon !== 'number') return [];

  const res = await safeFetch(
    `https://photon.komoot.io/reverse?lat=${lat}&lon=${lon}&layer=street&radius=${STREET_RADIUS_KM}&limit=${MAX_STREETS * 2}`,
    { headers: { 'Accept': 'application/json' }, tag: TAG, timeoutMs: 8_000 },
  );
  if (!res?.ok) return [];
  const geo = (await res.json().catch(() => null)) as { features?: Array<{ properties?: { name?: string } }> } | null;
  const names: string[] = [];
  for (const f of geo?.features ?? []) {
    const name = f.properties?.name?.trim();
    if (name && !names.some(n => normName(n) === normName(name))) names.push(name);
  }
  return names.slice(0, MAX_STREETS);
}

async function lookupAddresses(postcode: string, detail?: string): Promise<BinAddress[]> {
  const pc = normalisePostcode(postcode);
  const streets = detail ? [detail] : await nearbyStreets(pc);
  const perStreet = await Promise.all(streets.map(async street =>
    (await searchDirectory(KERBSIDE_DIRECTORY, street)).filter(r => titleMatchesStreet(r.title, street))));
  const seen = new Set<string>();
  const out: BinAddress[] = [];
  for (const r of perStreet.flat()) {
    if (seen.has(r.path)) continue;
    seen.add(r.path);
    out.push({ uprn: r.path, display: `${r.title}, Edinburgh`, postcode: pc });
  }
  if (!detail && !out.length) return [{ uprn: '', display: 'Enter your street', postcode: pc }];
  return out;
}

async function foodDayFor(street: string): Promise<string | null> {
  const hits = (await searchDirectory(FOOD_DIRECTORY, street)).filter(r => titleMatchesStreet(r.title, street));
  const exact = hits.find(r => normName(r.title) === normName(street)) ?? hits[0];
  if (!exact) return null;
  const html = await getText(`${SITE}/directory-record/${exact.path}`);
  return html ? parseRecordFields(html)['collection day'] ?? null : null;
}

async function getCollections(address: BinAddress): Promise<BinCollection[]> {
  if (!/^\d+\/[a-z0-9-]+$/i.test(address.uprn)) return [];
  const html = await getText(`${SITE}/directory-record/${address.uprn}`);
  if (!html) return [];
  const fields = parseRecordFields(html);
  const street = fields['street'] ?? fields['street name'] ?? '';
  const foodDay = street ? await foodDayFor(street) : null;
  const streams = edinburghStreams(fields, foodDay);
  if (streams.length === 0) {
    console.warn(`[${TAG}] unrecognised record format: ${Object.keys(fields).join('/')}`);
    return [];
  }
  return edinburghSchedule(streams, londonToday());
}

export const edinburghAdapter: BinAdapter = { lookupAddresses, getCollections };
export { GSS_CODE as EDINBURGH_GSS_CODE };
