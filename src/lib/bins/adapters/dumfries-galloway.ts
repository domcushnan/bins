/**
 * Dumfries and Galloway Council bin day adapter.
 * GSS: S12000006
 *
 * LocalGov Drupal waste-collection schedule. Both steps are plain GETs:
 *
 *   Address:    GET /bins-recycling/waste-collection-schedule/find?postcode={pc}
 *               → HTML with <select name="uprn">.
 *   Collection: GET /bins-recycling/waste-collection-schedule/download/{uprn}
 *               → iCalendar feed, one VEVENT per collection, e.g.
 *                 SUMMARY:Grey lidded bins for Non-recyclable waste for collection.
 *                 DTSTART;TZID=Europe/London:20261211T060000
 *
 * The old flow POSTed the address-select form for a form_build_id-bound
 * page; that page no longer renders a schedule, and its HTML /view/{uprn}
 * replacement lists only day numbers under month headings (no year), so the
 * ICS feed is the reliable source across the December → January rollover.
 *
 * Some properties (e.g. non-domestic) have no schedule: the feed is then an
 * empty VCALENDAR and we return [].
 */

import type { BinAdapter } from './base';
import type { BinAddress, BinCollection } from '../types';
import { htmlScrapeAdapter } from '../factories/html-scrape';

const GSS_CODE = 'S12000006';
const BASE_URL = 'https://www.dumfriesandgalloway.gov.uk';
const SCHEDULE_PATH = '/bins-recycling/waste-collection-schedule';

const HEADERS = {
  'User-Agent': 'Mozilla/5.0 (compatible; BinBot/1.0)',
  'Accept-Language': 'en-GB,en;q=0.9',
};

const TYPE_MAP: Array<[RegExp, BinCollection['bin_type']]> = [
  [/non.?recycl|general|residual|refuse/i, 'general'],
  [/food/i, 'food'],
  [/garden|green\s*waste/i, 'garden'],
  [/glass/i, 'glass'],
  [/clinical|medical|nappy/i, 'clinical'],
  [/recycl|plastic|cans|paper|card/i, 'recycling'],
];

function inferType(t: string): BinCollection['bin_type'] {
  for (const [re, type] of TYPE_MAP) if (re.test(t)) return type;
  return 'other';
}

const COLOURS = /\b(red|blue|grey|gray|green|brown|black|purple|burgundy|white|orange|yellow)\b/i;

/** Unfold RFC 5545 continuation lines and unescape text values. */
function unfold(ics: string): string[] {
  return ics.replace(/\r\n/g, '\n').replace(/\n[ \t]/g, '').split('\n');
}

function unescapeText(s: string): string {
  return s.replace(/\\n/gi, ' ').replace(/\\([,;\\])/g, '$1').replace(/\s+/g, ' ').trim();
}

function londonToday(now: Date): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Europe/London', year: 'numeric', month: '2-digit', day: '2-digit',
  }).format(now);
}

function frequencyFromDates(dates: string[]): BinCollection['frequency'] {
  const sorted = [...new Set(dates)].sort();
  if (sorted.length < 2) return 'unknown';
  const gaps: number[] = [];
  for (let i = 1; i < sorted.length; i++) {
    gaps.push((Date.parse(sorted[i]) - Date.parse(sorted[i - 1])) / 86_400_000);
  }
  gaps.sort((a, b) => a - b);
  const median = gaps[Math.floor(gaps.length / 2)];
  if (median <= 8) return 'weekly';
  if (median <= 16) return 'fortnightly';
  if (median === 28) return 'four-weekly';
  return 'unknown';
}

/**
 * Parse the council's ICS feed into upcoming collections (today onwards,
 * Europe/London date). Exported for tests.
 */
export function parseDgIcs(ics: string, now: Date = new Date()): BinCollection[] {
  if (!/BEGIN:VCALENDAR/i.test(ics)) return [];
  const today = londonToday(now);

  type Raw = { date: string; typeText: string; colour: string; summary: string };
  const raws: Raw[] = [];
  let summary = '';
  let date = '';
  let inEvent = false;

  for (const line of unfold(ics)) {
    if (/^BEGIN:VEVENT/i.test(line)) { inEvent = true; summary = ''; date = ''; continue; }
    if (/^END:VEVENT/i.test(line)) {
      inEvent = false;
      // "Grey lidded bins for Non-recyclable waste for collection."
      const m = summary.match(/^(.*?)\bbins?\s+for\s+(.+?)(?:\s+for\s+collection)?\.?$/i);
      if (date && m) {
        const colourMatch = m[1].match(COLOURS);
        raws.push({
          date,
          typeText: m[2].trim(),
          colour: colourMatch ? colourMatch[1].toLowerCase().replace('gray', 'grey') : 'unknown',
          summary,
        });
      }
      continue;
    }
    if (!inEvent) continue;
    const sm = line.match(/^SUMMARY(?:;[^:]*)?:(.*)$/i);
    if (sm) { summary = unescapeText(sm[1]); continue; }
    const dm = line.match(/^DTSTART(?:;[^:]*)?:(\d{4})(\d{2})(\d{2})/i);
    if (dm) date = `${dm[1]}-${dm[2]}-${dm[3]}`;
  }

  // Frequency per stream, computed over the whole feed.
  const byType = new Map<string, string[]>();
  for (const r of raws) {
    const k = r.typeText.toLowerCase();
    byType.set(k, [...(byType.get(k) ?? []), r.date]);
  }

  const seen = new Set<string>();
  const out: BinCollection[] = [];
  for (const r of raws.sort((a, b) => a.date.localeCompare(b.date))) {
    if (r.date < today) continue;
    const key = `${r.date}|${r.typeText.toLowerCase()}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({
      bin_type: inferType(r.typeText),
      date: r.date,
      colour: r.colour,
      frequency: frequencyFromDates(byType.get(r.typeText.toLowerCase()) ?? []),
      dateSource: 'calendar',
      notes: r.typeText,
    });
  }
  return out;
}

const addressImpl = htmlScrapeAdapter({
  gss_code: GSS_CODE,

  addressUrl: (postcode) =>
    `${BASE_URL}${SCHEDULE_PATH}/find?postcode=${encodeURIComponent(postcode)}`,
  addressRequestInit: () => ({ headers: { ...HEADERS, Accept: 'text/html,application/xhtml+xml' } }),
  parseAddresses: (html, postcode): BinAddress[] => {
    const selectMatch = html.match(/<select[^>]+name="uprn"[^>]*>([\s\S]*?)<\/select>/i);
    if (!selectMatch) return [];

    const out: BinAddress[] = [];
    const optRe = /<option[^>]+value="(\d+)"[^>]*>([^<]+)<\/option>/gi;
    let m: RegExpExecArray | null;
    while ((m = optRe.exec(selectMatch[1])) !== null) {
      const uprn = m[1].trim();
      const display = m[2].trim().replace(/\s+/g, ' ');
      if (uprn === '0' || !display || display.toLowerCase().includes('select')) continue;
      out.push({ uprn, display, postcode });
    }
    return out;
  },

  collectionUrl: () => BASE_URL,
  parseCollections: () => [],
  dedupe: false,
});

async function getCollections(address: BinAddress): Promise<BinCollection[]> {
  if (!/^\d+$/.test(address.uprn)) return [];
  const url = `${BASE_URL}${SCHEDULE_PATH}/download/${address.uprn}`;
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 20_000);
  try {
    const res = await fetch(url, {
      headers: { ...HEADERS, Accept: 'text/calendar,*/*;q=0.8' },
      signal: ctrl.signal,
    });
    if (!res.ok) return [];
    return parseDgIcs(await res.text());
  } catch (err) {
    console.error('[dumfries-galloway] ics fetch error:', String(err));
    return [];
  } finally {
    clearTimeout(timer);
  }
}

export const dumfriesGallowayAdapter: BinAdapter = {
  lookupAddresses: addressImpl.lookupAddresses,
  getCollections,
};

export { GSS_CODE as DUMFRIES_GALLOWAY_GSS_CODE };
