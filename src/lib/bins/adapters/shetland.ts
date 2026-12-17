/**
 * Shetland Islands Council bin day adapter.
 * GSS: S12000027
 *
 * Jadu CMS directory 12 ("Rubbish Collection Calendar"): one record per
 * street/area, each listing its postcode and the collection weekdays.
 *
 *   Address:    GET /directory/search?directoryID=12&keywords={postcode}
 *               → <ul class="list--record"> of /directory-record/{id}/{slug}
 *               links. Postcodes that no record lists (e.g. non-residential
 *               or new postcodes) fall back to the nearest postcodes from
 *               postcodes.io, searched in distance order.
 *   Collection: GET /directory-record/{id}/{slug} (404s without the slug,
 *               so the address uprn stores "{id}/{slug}") →
 *               <dl> of <dt>Recycling Collection Day</dt><dd>Monday</dd> /
 *               <dt>Rubbish Collection Day</dt>… — projected to the next
 *               occurrences of that weekday.
 *
 * The old adapter browsed the A-to-Z by ward initial (unrelated streets) and
 * parsed "Day: Monday" text / <th><td> rows, which the <dl> markup never
 * matched, so it always returned 0 collections.
 */

import type { BinAdapter } from './base';
import type { BinAddress, BinCollection } from '../types';

const BASE = 'https://www.shetland.gov.uk';
const DIR_ID = '12';
const NEAREST_LIMIT = 10;

const HEADERS = {
  'User-Agent': 'Mozilla/5.0 (compatible; BinBot/1.0)',
  'Accept': 'text/html,application/xhtml+xml',
  'Accept-Language': 'en-GB,en;q=0.9',
};

export const GSS_CODE = 'S12000027';

const WEEKDAYS: Record<string, number> = {
  sunday: 0, monday: 1, tuesday: 2, wednesday: 3,
  thursday: 4, friday: 5, saturday: 6,
};

function decode(s: string): string {
  return s
    .replace(/<[^>]+>/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&#0?39;|&apos;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&nbsp;/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function formatPostcode(raw: string): string {
  const c = raw.replace(/\s+/g, '').toUpperCase();
  return c.length > 3 ? `${c.slice(0, -3)} ${c.slice(-3)}` : c;
}

/** Today's date in Europe/London as a UTC-midnight Date. */
function londonToday(now: Date): Date {
  const iso = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Europe/London', year: 'numeric', month: '2-digit', day: '2-digit',
  }).format(now);
  return new Date(`${iso}T00:00:00Z`);
}

/** The next `count` dates (YYYY-MM-DD) falling on `weekday`, today included. */
export function upcomingWeekdayDates(weekday: string, count: number, now: Date = new Date()): string[] {
  const target = WEEKDAYS[weekday.trim().toLowerCase()];
  if (target === undefined) return [];
  const start = londonToday(now);
  const diff = (target - start.getUTCDay() + 7) % 7;
  const out: string[] = [];
  for (let i = 0; i < count; i++) {
    const d = new Date(start.getTime() + (diff + 7 * i) * 86_400_000);
    out.push(d.toISOString().slice(0, 10));
  }
  return out;
}

/** Parse the directory search results list. Exported for tests. */
export function parseShetlandSearch(html: string, postcode: string): BinAddress[] {
  const list = html.match(/<ul[^>]*class="[^"]*list--record[^"]*"[^>]*>([\s\S]*?)<\/ul>/i);
  if (!list) return [];
  const out: BinAddress[] = [];
  const seen = new Set<string>();
  const re = /<a[^>]+href="(?:https?:\/\/[^"/]+)?\/directory-record\/(\d+)\/([a-z0-9-]+)"[^>]*>([\s\S]*?)<\/a>/gi;
  let m: RegExpExecArray | null;
  while ((m = re.exec(list[1])) !== null) {
    const [, id, slug, text] = m;
    if (seen.has(id)) continue;
    seen.add(id);
    // The record URL 404s without its slug, so keep both: "{id}/{slug}".
    out.push({ uprn: `${id}/${slug}`, display: decode(text) || `Record ${id}`, postcode });
  }
  return out;
}

/** Parse a directory record's <dt>/<dd> pairs into collections. Exported for tests. */
export function parseShetlandRecord(html: string, now: Date = new Date()): BinCollection[] {
  const out: BinCollection[] = [];
  const pairRe = /<dt[^>]*>([\s\S]*?)<\/dt>\s*<dd[^>]*>([\s\S]*?)<\/dd>/gi;
  let m: RegExpExecArray | null;
  while ((m = pairRe.exec(html)) !== null) {
    const label = decode(m[1]);
    const value = decode(m[2]);
    if (!/collection\s+day/i.test(label)) continue;
    const isRecycling = /recycl/i.test(label);
    const isRubbish = /rubbish|refuse|general|waste/i.test(label);
    if (!isRecycling && !isRubbish) continue;

    // A value may name more than one day, e.g. "Monday and Thursday".
    const days = value.match(/\b(mon|tues|wednes|thurs|fri|satur|sun)day\b/gi) ?? [];
    for (const day of days) {
      for (const date of upcomingWeekdayDates(day, 2, now)) {
        out.push({
          bin_type: isRecycling ? 'recycling' : 'general',
          date,
          colour: 'unknown',
          frequency: 'unknown',
          notes:
            `${label}: ${day}. Projected from the collection weekday — check the ` +
            'Shetland Islands Council collection calendar for holiday changes.',
        });
      }
    }
  }
  return out.sort((a, b) => a.date.localeCompare(b.date) || a.bin_type.localeCompare(b.bin_type));
}

async function fetchText(url: string, accept = HEADERS.Accept): Promise<string | null> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 20_000);
  try {
    const res = await fetch(url, { headers: { ...HEADERS, Accept: accept }, signal: ctrl.signal });
    if (!res.ok) return null;
    return await res.text();
  } catch (err) {
    console.error('[shetland] fetch error:', String(err));
    return null;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Record URL from the stored "{id}/{slug}" uprn. Bare numeric ids (saved by
 * the previous adapter, whose display was the de-slugged title) rebuild the
 * slug from the display text.
 */
export function recordUrl(address: BinAddress): string | null {
  const full = address.uprn.match(/^(\d+)\/([a-z0-9-]+)$/);
  if (full) return `${BASE}/directory-record/${full[1]}/${full[2]}`;
  if (/^\d+$/.test(address.uprn)) {
    const slug = address.display.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
    if (slug) return `${BASE}/directory-record/${address.uprn}/${slug}`;
  }
  return null;
}

async function searchDirectory(keywords: string, postcode: string): Promise<BinAddress[]> {
  const qs = new URLSearchParams({ directoryID: DIR_ID, keywords });
  const html = await fetchText(`${BASE}/directory/search?${qs.toString()}`);
  return html ? parseShetlandSearch(html, postcode) : [];
}

async function nearestPostcodes(postcode: string): Promise<string[]> {
  const clean = postcode.replace(/\s+/g, '');
  const text = await fetchText(
    `https://api.postcodes.io/postcodes/${encodeURIComponent(clean)}/nearest?limit=${NEAREST_LIMIT + 1}&radius=2000`,
    'application/json',
  );
  if (!text) return [];
  try {
    const j = JSON.parse(text) as { result?: Array<{ postcode?: string }> | null };
    return (j.result ?? [])
      .map(r => r.postcode ?? '')
      .filter(p => p && p.replace(/\s+/g, '') !== clean.toUpperCase());
  } catch {
    return [];
  }
}

export const shetlandAdapter: BinAdapter = {
  async lookupAddresses(postcode: string): Promise<BinAddress[]> {
    const pc = formatPostcode(postcode);
    if (!/^ZE\d/.test(pc)) return [];

    const direct = await searchDirectory(pc, pc);
    if (direct.length) return direct;

    // No record lists this postcode: offer the records for the nearest
    // postcodes that do have one.
    for (const near of await nearestPostcodes(pc)) {
      const hits = await searchDirectory(near, pc);
      if (hits.length) return hits;
    }
    return [];
  },

  async getCollections(address: BinAddress): Promise<BinCollection[]> {
    const url = recordUrl(address);
    if (!url) return [];
    const html = await fetchText(url);
    return html ? parseShetlandRecord(html) : [];
  },
};
