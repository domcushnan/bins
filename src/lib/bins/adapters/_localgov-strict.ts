/**
 * Strict client for councils on the LocalGov Drupal waste-collection module
 * (localgov_waste_collection), used by Cumberland, Westmorland and Furness
 * and Blackburn with Darwen.
 *
 * The module serves two plain GET pages under the schedule path:
 *   1. {path}/find?postcode={pc}
 *        200 → address form with <select name="uprn"> options
 *        302 → back to {path} when the postcode has no properties
 *   2. {path}/view/{uprn}
 *        → <li class="waste-collection__day"> entries, each with
 *          <time datetime="YYYY-MM-DD">, a "--type" span and a "--colour" span
 *          (the colour span holds a label such as "Refuse" or "grey").
 *        Some councils redirect the view to a parent property; we follow it.
 *
 * Unlike the generic factory, HTTP failures and unexpected pages throw, past
 * dates (London time) are dropped, and two different streams on the same
 * day are both kept.
 */

import type { BinAdapter } from './base';
import type { BinAddress, BinCollection } from '../types';
import { inferBinType, normalisePostcode, safeFetch } from '../parsing';

export interface LocalGovStrictConfig {
  /** Short name used in errors and logs, e.g. "Cumberland". */
  name: string;
  /** Absolute URL of the schedule page (no trailing slash needed). */
  scheduleUrl: string;
  /** Map the type text to a bin type. */
  binType?: (typeText: string) => BinCollection['bin_type'];
  /** Map type text and colour-span text to a colour. */
  colour?: (typeText: string, badgeText: string) => string;
  frequency?: BinCollection['frequency'];
}

export function decodeHtmlText(s: string): string {
  return s
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&#0?39;|&apos;/g, "'")
    .replace(/&rsquo;|&lsquo;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)))
    .replace(/&amp;/g, '&')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Today's date in London as YYYY-MM-DD. */
export function londonToday(now: Date = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Europe/London', year: 'numeric', month: '2-digit', day: '2-digit',
  }).format(now);
}

/** Read the address options from the find page. Throws if the form is missing. */
export function parseFindPage(html: string, postcode: string): BinAddress[] {
  const select = /<select\b[^>]*\bname="uprn"[^>]*>([\s\S]*?)<\/select>/i.exec(html);
  if (!select) throw new Error('unexpected address page (no address list)');
  const out: BinAddress[] = [];
  const seen = new Set<string>();
  const optRe = /<option\b[^>]*\bvalue="(\d+)"[^>]*>([\s\S]*?)<\/option>/gi;
  let m: RegExpExecArray | null;
  while ((m = optRe.exec(select[1])) !== null) {
    const display = decodeHtmlText(m[2]);
    if (!display || seen.has(m[1])) continue;
    seen.add(m[1]);
    out.push({ uprn: m[1], display, postcode });
  }
  return out;
}

const STREAM_PATTERNS: ReadonlyArray<readonly [RegExp, BinCollection['bin_type']]> = [
  [/garden|green\s+waste/i, 'garden'],
  [/non.?recycl|domestic|general|household|refuse|residual|rubbish|landfill/i, 'general'],
  [/food/i, 'food'],
  [/recycl|paper|card|glass|plastic|metal|\bcans?\b|carton/i, 'recycling'],
  [/clinical|medical|nappy|hygiene/i, 'clinical'],
];

/** Bin type for the module's type text ("Domestic Waste", "Paper and cardboard", ...). */
export function localGovBinType(typeText: string): BinCollection['bin_type'] {
  for (const [re, t] of STREAM_PATTERNS) if (re.test(typeText)) return t;
  return inferBinType(typeText);
}

const COLOUR_WORDS = /\b(green|blue|brown|grey|gray|black|purple|burgundy|red|white|orange|yellow|pink)\b/i;

/** Colour named in the badge text, or 'unknown'. */
export function badgeColour(badgeText: string): string {
  const m = COLOUR_WORDS.exec(badgeText);
  return m ? m[1].toLowerCase().replace('gray', 'grey') : 'unknown';
}

/** Read collection days from the view page, dropping dates before `today`. */
export function parseViewPage(
  html: string,
  opts: Pick<LocalGovStrictConfig, 'binType' | 'colour' | 'frequency'> = {},
  today: string = londonToday(),
): BinCollection[] {
  if (!/class="[^"]*\bwaste-collection\b/.test(html)) {
    throw new Error('unexpected schedule page');
  }
  const binType = opts.binType ?? localGovBinType;
  const colour = opts.colour ?? ((_t: string, badge: string) => badgeColour(badge));

  const out: BinCollection[] = [];
  const seen = new Set<string>();
  const dayRe = /<li\s+class="waste-collection__day">([\s\S]*?)<\/li>/gi;
  let d: RegExpExecArray | null;
  while ((d = dayRe.exec(html)) !== null) {
    const inner = d[1];
    const dt = /<time\b[^>]*\bdatetime="(\d{4}-\d{2}-\d{2})/i.exec(inner);
    if (!dt || dt[1] < today) continue;
    const typeMatch = /waste-collection__day--type"[^>]*>([\s\S]*?)<\/span>/i.exec(inner);
    const typeText = typeMatch ? decodeHtmlText(typeMatch[1]) : '';
    if (!typeText) continue;
    // The colour span may wrap a nested label span; take everything after it.
    const badgeIdx = inner.search(/waste-collection__day--colour\b/);
    const badgeText = badgeIdx >= 0 ? decodeHtmlText(inner.slice(inner.indexOf('>', badgeIdx) + 1)) : '';
    const key = `${dt[1]}|${typeText.toLowerCase()}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({
      bin_type: binType(typeText),
      date: dt[1],
      colour: colour(typeText, badgeText),
      frequency: opts.frequency ?? 'unknown',
      notes: typeText,
    });
  }
  return out.sort((a, b) => a.date.localeCompare(b.date));
}

export function localGovStrictAdapter(config: LocalGovStrictConfig): BinAdapter {
  const base = config.scheduleUrl.replace(/\/+$/, '');
  const tag = `localgov:${config.name}`;
  const headers = { 'Accept-Language': 'en-GB,en;q=0.9' };

  return {
    async lookupAddresses(rawPostcode: string): Promise<BinAddress[]> {
      const postcode = normalisePostcode(rawPostcode);
      const url = `${base}/find?postcode=${encodeURIComponent(postcode)}`;
      const res = await safeFetch(url, { headers, redirect: 'manual', tag });
      if (!res) throw new Error(`${config.name}: address lookup failed (network)`);
      if (res.status >= 300 && res.status < 400) {
        // A postcode with no properties is sent back to the search form.
        const loc = res.headers.get('location') ?? '';
        const view = /\/view\/(\d+)/.exec(loc);
        if (view) return [{ uprn: view[1], display: postcode, postcode }];
        return [];
      }
      if (!res.ok) {
        throw new Error(`${config.name}: address lookup HTTP ${res.status}`);
      }
      return parseFindPage(await res.text(), postcode);
    },

    async getCollections(address: BinAddress): Promise<BinCollection[]> {
      const url = `${base}/view/${encodeURIComponent(address.uprn)}`;
      const res = await safeFetch(url, { headers, tag });
      if (!res) throw new Error(`${config.name}: schedule lookup failed (network)`);
      if (!res.ok) {
        throw new Error(`${config.name}: schedule lookup HTTP ${res.status}`);
      }
      return parseViewPage(await res.text(), config);
    },
  };
}
