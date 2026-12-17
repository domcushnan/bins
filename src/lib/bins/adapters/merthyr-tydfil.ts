/**
 * Merthyr Tydfil County Borough Council bin day adapter.
 * GSS: W06000024
 *
 * Postcode-only Umbraco surface controller:
 *   GET /umbraco/Surface/BinDaySurface/GetCollectionDay?postcode=…
 *   → HTML snippet with "This is week one|two" + lines like
 *     "Your recycling collection day is Monday every week."
 *     "Your household waste collection day is Monday in week two."
 *
 * No per-property UPRN; address = normalised postcode. Both lookups call
 * the same endpoint and parse the same shape, so the adapter is wired as
 * a single htmlScrapeAdapter where address/collection URLs both point at
 * the snippet endpoint and the parsers project from the same text.
 */

import type { BinAddress, BinCollection } from '../types';
import { htmlScrapeAdapter } from '../factories/html-scrape';

const GSS_CODE = 'W06000024';

const API_URL = 'https://www.merthyr.gov.uk/umbraco/Surface/BinDaySurface/GetCollectionDay';
const HEADERS = {
  'User-Agent': 'Mozilla/5.0 (compatible; BinDayBot/1.0)',
  Referer: 'https://www.merthyr.gov.uk/resident/bins-and-recycling/check-your-collection-day/',
};

const DAY_INDEX: Record<string, number> = {
  sunday: 0, monday: 1, tuesday: 2, wednesday: 3,
  thursday: 4, friday: 5, saturday: 6,
};

const TYPE_MAP: Array<[RegExp, BinCollection['bin_type']]> = [
  [/recycl/i, 'recycling'],
  [/garden|green\s+waste/i, 'garden'],
  [/food\s+waste/i, 'food'],
  [/household|general|residual|refuse|rubbish|black|grey|wheelie/i, 'general'],
];

const COLOUR_MAP: Array<[RegExp, string]> = [
  [/recycl/i, 'blue'],
  [/garden|green\s+waste/i, 'green'],
  [/food\s+waste/i, 'brown'],
  [/household|general|refuse|rubbish|wheelie/i, 'black'],
];

function inferBinType(t: string): BinCollection['bin_type'] {
  for (const [re, type] of TYPE_MAP) if (re.test(t)) return type;
  return 'other';
}
function inferColour(t: string): string {
  for (const [re, c] of COLOUR_MAP) if (re.test(t)) return c;
  return 'unknown';
}

function stripHtml(html: string): string {
  return html
    .replace(/<[^>]+>/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&nbsp;/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

interface ParsedSchedule {
  currentWeek: 1 | 2;
  entries: Array<{ label: string; dayIndex: number; weekNum: 1 | 2 | 0 }>;
}

function parseHtml(html: string): ParsedSchedule | null {
  const text = stripHtml(html);
  if (/no results for/i.test(text)) return null;
  if (!/collection days for/i.test(text)) return null;

  const weekMatch = /this is week\s+(one|two)/i.exec(text);
  const currentWeek: 1 | 2 = weekMatch?.[1]?.toLowerCase() === 'two' ? 2 : 1;

  const LINE_RE =
    /your\s+(.+?)\s+collection day is\s+(monday|tuesday|wednesday|thursday|friday|saturday|sunday)(?:\s+in\s+week\s+(one|two)|\s+(every\s+week))?/gi;

  const entries: ParsedSchedule['entries'] = [];
  let m: RegExpExecArray | null;
  while ((m = LINE_RE.exec(text)) !== null) {
    const dayIndex = DAY_INDEX[m[2].toLowerCase()];
    if (dayIndex === undefined) continue;
    const weekNum: 1 | 2 | 0 = m[4]
      ? 0
      : m[3]?.toLowerCase() === 'two' ? 2 : 1;
    entries.push({ label: m[1].trim(), dayIndex, weekNum });
  }
  return entries.length === 0 ? null : { currentWeek, entries };
}

function nextCollectionDates(
  targetDow: number,
  currentWeekNum: 1 | 2,
  collectionWeekNum: 1 | 2 | 0,
  count: number,
): string[] {
  const today = new Date();
  today.setHours(0, 0, 0, 0);

  const dates: string[] = [];
  for (let offset = 0; offset < 56 && dates.length < count; offset++) {
    const candidate = new Date(today);
    candidate.setDate(today.getDate() + offset);
    if (candidate.getDay() !== targetDow) continue;

    const weeksFromToday = Math.floor(offset / 7);
    const candidateWeekNum = ((currentWeekNum - 1 + weeksFromToday) % 2) + 1;

    if (collectionWeekNum === 0 || candidateWeekNum === collectionWeekNum) {
      const y = candidate.getFullYear();
      const mo = String(candidate.getMonth() + 1).padStart(2, '0');
      const d = String(candidate.getDate()).padStart(2, '0');
      dates.push(`${y}-${mo}-${d}`);
    }
  }
  return dates;
}

function normalisedPostcode(raw: string): string {
  return raw
    .trim()
    .toUpperCase()
    .replace(/\s+/g, ' ')
    .replace(/(\w{3})$/, ' $1')
    .trim();
}

export const merthyrTydfilAdapter = htmlScrapeAdapter({
  gss_code: GSS_CODE,

  addressUrl: (postcode) =>
    `${API_URL}?postcode=${encodeURIComponent(postcode.replace(/\s+/g, ''))}`,
  addressRequestInit: () => ({ headers: HEADERS }),
  parseAddresses: (html, postcode): BinAddress[] => {
    if (!parseHtml(html)) return [];
    const norm = normalisedPostcode(postcode);
    return [{
      uprn: norm.replace(/\s/g, ''),
      display: norm,
      postcode: norm,
    }];
  },

  collectionUrl: (address) =>
    `${API_URL}?postcode=${encodeURIComponent((address.postcode ?? '').replace(/\s+/g, ''))}`,
  collectionRequestInit: () => ({ headers: HEADERS }),
  parseCollections: (html): BinCollection[] => {
    const schedule = parseHtml(html);
    if (!schedule) return [];

    const out: BinCollection[] = [];
    for (const { label, dayIndex, weekNum } of schedule.entries) {
      const frequency: BinCollection['frequency'] =
        weekNum === 0 ? 'weekly' : 'fortnightly';
      const bin_type = inferBinType(label);
      const colour = inferColour(label);
      const notes = `${label.charAt(0).toUpperCase() + label.slice(1)} collection — ${
        weekNum === 0 ? 'every week' : `week ${weekNum === 1 ? 'one' : 'two'}`
      }`;

      for (const date of nextCollectionDates(dayIndex, schedule.currentWeek, weekNum, 4)) {
        out.push({ bin_type, date, colour, frequency, notes });
      }
    }
    out.sort((a, b) => a.date.localeCompare(b.date));
    return out;
  },

  dedupe: false,
});

export { GSS_CODE as MERTHYR_TYDFIL_GSS_CODE };
