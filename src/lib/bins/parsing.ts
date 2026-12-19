/**
 * Shared parsing utilities for council bin adapters.
 *
 * Every adapter previously held its own copy of these maps and helpers. They
 * are now consolidated here. The maps are ordered most-specific first so that
 * e.g. "Recycling and Food Waste" matches `recycling`, not `food`.
 *
 * Council-specific adapters can either:
 *   - call inferBinType/inferColour/inferFrequency directly, or
 *   - pass a council-specific extension map to the `extend*` variants below.
 */

import {londonDateKey} from './collection-time';
import type { BinCollection } from './types';
import { fetchWithIntermediates, needsIntermediateCerts } from './tls';

// ── User agent ────────────────────────────────────────────────────────────────

export const BROWSER_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 ' +
  '(KHTML, like Gecko) Chrome/134.0.0.0 Safari/537.36';

// ── Bin type inference ────────────────────────────────────────────────────────

/**
 * Canonical bin-type patterns. Order matters: more-specific patterns first
 * so combined waste streams ("recycling + food") aren't mis-tagged.
 */
export const BIN_TYPE_PATTERNS: ReadonlyArray<readonly [RegExp, BinCollection['bin_type']]> = [
  // Combined streams — must come before any single-stream match
  [/recycl\w*\s*(?:and|&|\+)\s*food|food\s+(?:and|&|\+)\s*recycl|mixed\s+recycl/i, 'recycling'],
  // Food
  [/food\s+(?:waste|caddy|bin)|food/i, 'food'],
  // Recycling — wide net of British council terminology
  [/recycl|blue\s*(?:box|bin|bag|sack|lidded)|paper|card(?:board)?|carton|pulp|commingled/i, 'recycling'],
  // Garden / green waste
  [/garden|green\s+waste|brown\s*(?:bin|lidded)/i, 'garden'],
  // Glass
  [/glass/i, 'glass'],
  // Clinical
  [/clinical|medical|ahp|nappy|hygiene\s+waste/i, 'clinical'],
  // General / residual — match late so it doesn't swallow more specific terms
  [/black\s*(?:bin|bag|box)|grey|gray|general|residual|rubbish|refuse|wheelie|non.?recycl/i, 'general'],
];

export function inferBinType(text: string): BinCollection['bin_type'] {
  for (const [re, type] of BIN_TYPE_PATTERNS) {
    if (re.test(text)) return type;
  }
  return 'other';
}

/** Variant that prepends council-specific patterns. */
export function inferBinTypeWith(
  extra: ReadonlyArray<readonly [RegExp, BinCollection['bin_type']]>,
  text: string,
): BinCollection['bin_type'] {
  for (const [re, type] of extra) {
    if (re.test(text)) return type;
  }
  return inferBinType(text);
}

// ── Colour inference ──────────────────────────────────────────────────────────

export const COLOUR_PATTERNS: ReadonlyArray<readonly [RegExp, string]> = [
  // Only explicit colour words. The same waste stream can have very
  // different equipment in neighbouring council areas.
  [/\bbrown\b/i, 'brown'],
  [/\bblack\b/i, 'black'],
  [/\bblue\b/i, 'blue'],
  [/\bgreen\b/i, 'green'],
  [/\b(clear|transparent)\b/i, 'clear'],
  [/\bgr[ae]y\b/i, 'grey'],
  [/\bsilver\b/i, 'silver'],
  [/\bpurple\b/i, 'purple'],
  [/\bburgundy\b/i, 'burgundy'],
  [/\bred\b/i, 'red'],
  [/\byellow\b/i, 'yellow'],
  [/\borange\b/i, 'orange'],
  [/\bwhite\b/i, 'white'],
  [/\bpink\b/i, 'pink'],
  [/\baqua\b/i, 'aqua'],
];

export function inferColour(text: string): string {
  // Green waste describes the material. Multiple colours need a local
  // rule to identify the body, lid or alternative containers.
  const label=text.replace(/\bgreen[ -]+waste\b/gi,'');
  const matches=COLOUR_PATTERNS.filter(([re])=>re.test(label));
  return matches.length===1 ? matches[0][1] : 'unknown';
}

export function inferColourWith(
  extra: ReadonlyArray<readonly [RegExp, string]>,
  text: string,
): string {
  for (const [re, colour] of extra) {
    if (re.test(text)) return colour;
  }
  return inferColour(text);
}

// ── Frequency inference ──────────────────────────────────────────────────────

export function inferFrequency(text: string): BinCollection['frequency'] {
  if (/weekly|every\s+week/i.test(text)) return 'weekly';
  if (/fortnightly|every\s+(?:two|2)\s+weeks?|2.?weekly|bi-?weekly/i.test(text)) return 'fortnightly';
  if (/monthly|every\s+month/i.test(text)) return 'monthly';
  return 'unknown';
}

// ── UK date parsing ──────────────────────────────────────────────────────────

const MONTHS: Record<string, number> = {
  january: 1, february: 2, march: 3, april: 4, may: 5, june: 6,
  july: 7, august: 8, september: 9, october: 10, november: 11, december: 12,
  jan: 1, feb: 2, mar: 3, apr: 4,
  jun: 6, jul: 7, aug: 8, sep: 9, sept: 9, oct: 10, nov: 11, dec: 12,
};

/**
 * Parse a UK-format date into ISO YYYY-MM-DD.
 * Handles:
 *   - "25th May 2026", "2 March 2026"
 *   - "Tuesday, 12th May" (no year — see below)
 *   - "12/03/2026", "12-03-2026" (DD/MM/YYYY)
 *   - "2026-03-12" (already ISO — pass-through)
 *
 * Impossible dates ("31/02/2027", "2027-13-01", "45 May") return null rather
 * than an invalid key that would be stored and later silently dropped.
 *
 * Year-less dates are placed in the year that puts them between 90 days
 * before and 275 days after today's London date. So in late December
 * "3 January" means next year, and in early January "15 December" means the
 * December just gone (a past date the page drops), not one eleven months away.
 */
export function parseUkDate(raw: string, now: Date = new Date()): string | null {
  const s = raw.trim();

  // Already-ISO
  const iso = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (iso) return validDateKey(+iso[1], +iso[2], +iso[3]);

  // DD/MM/YYYY or DD-MM-YYYY
  const slash = s.match(/(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{4})/);
  if (slash) return validDateKey(+slash[3], +slash[2], +slash[1]);

  // "Tuesday, 12th May" or "12th May" or "12 May 2026"
  // Strip leading weekday + comma, then match day month [year]
  const stripped = s.replace(/^[A-Za-z]+,?\s*/, '').trim();
  const word = stripped.match(/^(\d{1,2})(?:st|nd|rd|th)?\s+([A-Za-z]+)(?:\s+(\d{4}))?$/i);
  if (word) {
    const day = parseInt(word[1], 10);
    const month = MONTHS[word[2].toLowerCase()];
    if (!month) return null;
    if (word[3]) return validDateKey(parseInt(word[3], 10), month, day);
    return validDateKey(inferYear(month, day, now), month, day);
  }

  return null;
}

const DAY_MS = 24 * 60 * 60 * 1000;
// A "next collection" heading may omit the year. A stale date must not
// become a pickup many months away. Check the weekday across New Year.
export function parseNextWeekday(raw:string,now=new Date()):string|null {
  const m=/^(Mon(?:day)?|Tue(?:sday)?|Wed(?:nesday)?|Thu(?:rsday)?|Fri(?:day)?|Sat(?:urday)?|Sun(?:day)?),? (\d{1,2} [a-z]+(?: \d{4})?)$/i.exec(raw.trim());
  if(!m) return null;
  const today=londonDateKey(now);
  const date=parseUkDate(m[2],now);
  if(!date || date<today || Date.parse(date)>Date.parse(today)+60*DAY_MS) return null;
  const weekday=new Date(date).toUTCString().slice(0,3);
  return weekday.toLowerCase()===m[1].slice(0,3).toLowerCase()?date:null;
}

const NO_YEAR_LOOKBACK_DAYS = 90;
const NO_YEAR_LOOKAHEAD_DAYS = 275;

function validDateKey(year: number, month: number, day: number): string | null {
  if (month < 1 || month > 12 || day < 1 || day > 31) return null;
  const d = new Date(Date.UTC(year, month - 1, day));
  if (d.getUTCFullYear() !== year || d.getUTCMonth() !== month - 1 || d.getUTCDate() !== day) {
    return null;
  }
  return `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

/** Year for a year-less day/month, relative to today's date in London. */
function inferYear(month: number, day: number, now: Date): number {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Europe/London', year: 'numeric', month: 'numeric', day: 'numeric',
  }).formatToParts(now);
  const get = (t: string) => Number(parts.find(p => p.type === t)?.value);
  const year = get('year');
  const today = Date.UTC(year, get('month') - 1, get('day'));
  // A year-less "29 February" that lands in a non-leap year is rejected by validDateKey.
  const at = (y: number) => Date.UTC(y, month - 1, day);
  if (at(year) < today - NO_YEAR_LOOKBACK_DAYS * DAY_MS) return year + 1;
  if (at(year) > today + NO_YEAR_LOOKAHEAD_DAYS * DAY_MS) return year - 1;
  return year;
}

// ── Deduplication ────────────────────────────────────────────────────────────

/** Dedupe by (date, bin_type) keeping first occurrence. */
export function dedupeCollections(collections: BinCollection[]): BinCollection[] {
  const seen = new Set<string>();
  return collections.filter(c => {
    const key = `${c.date}:${c.bin_type}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

// ── Safe fetch ───────────────────────────────────────────────────────────────

export interface SafeFetchOptions extends Omit<RequestInit, 'signal'> {
  /** Abort after this many milliseconds. Defaults to 20s. */
  timeoutMs?: number;
  /** Tag used in error logs. */
  tag?: string;
}

/**
 * fetch() with a default timeout, UA header, and consistent error logging.
 * Returns null on any failure — callers that need the response status
 * should use fetch directly.
 */
export async function safeFetch(
  url: string,
  opts: SafeFetchOptions = {},
): Promise<Response | null> {
  const { timeoutMs = 20_000, tag, headers, ...rest } = opts;
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const init: RequestInit = {
      ...rest,
      signal: ctrl.signal,
      headers: { 'User-Agent': BROWSER_UA, ...headers },
    };
    const res = needsIntermediateCerts(url)
      ? await fetchWithIntermediates(url, init)
      : await fetch(url, init);
    return res;
  } catch (err) {
    if (tag) console.error(`[${tag}] fetch error:`, String(err));
    return null;
  } finally {
    clearTimeout(timer);
  }
}

// ── Blocked lookups ───────────────────────────────────────────────────────────

/**
 * Thrown when a council site refuses or challenges our request rather than
 * answering it. Callers let it propagate so the user sees "lookup failed"
 * instead of an empty address list that reads as "no addresses here".
 */
export class LookupBlockedError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'LookupBlockedError';
  }
}

/** Statuses that mean "we were refused", not "nothing found". */
export function isBlockingStatus(status: number): boolean {
  return status === 401 || status === 403 || status === 429;
}

// Markers that only appear on interstitial challenge/block pages, not on the
// normal pages that merely load a vendor's script.
const CHALLENGE_MARKERS: RegExp[] = [
  /<title>\s*Just a moment\.{3}\s*<\/title>/i,        // Cloudflare JS challenge
  /window\._cf_chl_opt|cf-chl-widget|cf_chl_prog/i,      // Cloudflare managed challenge
  /<title>\s*Attention Required! \| Cloudflare/i,       // Cloudflare block
  /Incapsula incident ID|Request unsuccessful\. Incapsula/i, // Imperva block
  /Sucuri WebSite Firewall - Access Denied/i,
  /<title>\s*Access Denied\s*<\/title>[\s\S]{0,2000}Reference&#32;&#35;/i, // Akamai
];

/**
 * True for an interstitial challenge or block page. The Imperva challenge is a
 * near-empty page that only embeds its resource iframe; a normal page that
 * also loads that script is much longer, so it needs the size check.
 */
export function looksLikeChallengePage(body: string): boolean {
  if (CHALLENGE_MARKERS.some((re) => re.test(body))) return true;
  return body.length < 4000 && /_Incapsula_Resource/.test(body);
}

/**
 * For address lookups: throw LookupBlockedError when the request never got an
 * answer (connection refused, DNS failure, timeout), was refused with a 401, 403 or
 * 429, or got a bot-challenge page. Other statuses are left to the caller.
 */
export function assertNotBlocked(
  res: Response | null,
  body: string | null,
  tag: string,
): void {
  if (!res) throw new LookupBlockedError(`${tag}: council site did not answer`);
  if (isBlockingStatus(res.status)) {
    throw new LookupBlockedError(`${tag}: council site refused the request (HTTP ${res.status})`);
  }
  if (body !== null && looksLikeChallengePage(body)) {
    throw new LookupBlockedError(`${tag}: council site served a bot challenge`);
  }
}

/**
 * A URL safe to write to logs: origin and path only, with the query dropped and
 * any postcode-like or long numeric path segment (UPRNs, property ids) masked.
 */
export function redactUrl(raw: string | URL): string {
  try {
    const u = new URL(String(raw));
    const path = u.pathname
      .split('/')
      .map((seg) => (/\d{5,}/.test(seg) || /[A-Z]{1,2}\d[A-Z\d]?(\s|%20|\+)?\d[A-Z]{2}/i.test(seg) ? ':id' : seg))
      .join('/');
    return `${u.origin}${path}`;
  } catch {
    return '<url>';
  }
}

// ── Postcode normalisation ────────────────────────────────────────────────────

/** Uppercase, single-space, trimmed — what most council sites expect. */
export function normalisePostcode(raw: string): string {
  return raw.trim().toUpperCase().replace(/\s+/g, ' ');
}
