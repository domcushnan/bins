/**
 * London Borough of Islington bin day adapter.
 * GSS: E09000019
 *
 * Two plain GETs on islington.gov.uk:
 *   1. /your-area?Postcode={pc}                  → <select id="Uprn"> options
 *   2. /your-area?Postcode={pc}&Uprn={uprn}      → "Waste and recycling collections" section
 *
 * Islington gives DAY-OF-WEEK schedules ("collected every week on Tuesday, Friday")
 * rather than specific dates — we compute the next occurrence per day.
 */

import type { BinAddress, BinCollection } from '../types';
import { htmlScrapeAdapter } from '../factories/html-scrape';
import { dedupeCollections } from '../parsing';

const GSS_CODE = 'E09000019';
const BASE_URL = 'https://www.islington.gov.uk';

const BIN_TYPE_PATTERNS: ReadonlyArray<readonly [RegExp, BinCollection['bin_type']]> = [
  [/food\s+waste|food/i, 'food'],
  [/mixed\s+recycl|recycl/i, 'recycling'],
  [/garden|green\s+waste/i, 'garden'],
  [/glass/i, 'glass'],
  [/clinical|medical/i, 'clinical'],
  [/non.recycl|rubbish|domestic|general|residual|black/i, 'general'],
];

const COLOUR_PATTERNS: ReadonlyArray<readonly [RegExp, string]> = [
  [/black|rubbish|non.recycl/i, 'black'],
  [/blue|recycl/i, 'blue'],
  [/green|garden/i, 'green'],
  [/brown|food/i, 'brown'],
  [/glass/i, 'clear'],
  [/purple/i, 'purple'],
];

function inferBinType(text: string): BinCollection['bin_type'] {
  for (const [re, t] of BIN_TYPE_PATTERNS) if (re.test(text)) return t;
  return 'other';
}
function inferColour(text: string): string {
  for (const [re, c] of COLOUR_PATTERNS) if (re.test(text)) return c;
  return 'unknown';
}

const DAYS_OF_WEEK: Record<string, number> = {
  monday: 0, tuesday: 1, wednesday: 2, thursday: 3,
  friday: 4, saturday: 5, sunday: 6,
};

function nextOccurrence(dayName: string): string {
  const dayIdx = DAYS_OF_WEEK[dayName.toLowerCase()];
  if (dayIdx === undefined) return '';
  const now = new Date();
  const todayIdx = (now.getDay() + 6) % 7;
  const daysUntil = (dayIdx - todayIdx + 7) % 7;
  const target = new Date(now);
  target.setDate(now.getDate() + daysUntil);
  return target.toISOString().slice(0, 10);
}

function stripTags(html: string): string {
  return html
    .replace(/<script[^>]*>[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[^>]*>[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&amp;/g, '&').replace(/&nbsp;/g, ' ').replace(/&#39;/g, "'")
    .replace(/\s+/g, ' ').trim();
}

function parseAddresses(html: string, postcode: string): BinAddress[] {
  const selectMatch = html.match(/<select[^>]*id="Uprn"[^>]*>([\s\S]*?)<\/select>/i);
  if (!selectMatch) return [];

  const out: BinAddress[] = [];
  const optionRe = /<option\s+value="(\d+)">([^<]+)<\/option>/gi;
  let m: RegExpExecArray | null;
  while ((m = optionRe.exec(selectMatch[1])) !== null) {
    const display = m[2].trim();
    if (!m[1] || display.toLowerCase().includes('please select')) continue;
    out.push({ uprn: m[1], display, postcode });
  }
  return out;
}

function parseCollections(html: string): BinCollection[] {
  const text = stripTags(html);
  const wasteIdx = text.indexOf('Waste and recycling collections');
  if (wasteIdx === -1) return [];

  const nextSection = text.indexOf('Mixed recycling points', wasteIdx);
  const section = nextSection > -1 ? text.slice(wasteIdx, nextSection) : text.slice(wasteIdx, wasteIdx + 2000);

  const ITEM_RE =
    /([^,]+?)(?:\s*-\s*[^,]+?)?,\s*collected\s+(every\s+week|every\s+two\s+weeks?|fortnightly)\s+on\s+([\w,\s]+?)(?:\s*(?=\w.*?(?:,\s*collected|Find\s+out|We\s+are|$)))/gi;

  const out: BinCollection[] = [];
  let m: RegExpExecArray | null;
  while ((m = ITEM_RE.exec(section)) !== null) {
    const serviceDesc = m[1].trim();
    const freqWord = m[2].trim().toLowerCase();
    const daysRaw = m[3].trim();

    const bin_type = inferBinType(serviceDesc);
    const colour = inferColour(serviceDesc);
    const frequency: BinCollection['frequency'] =
      /fortnightly|two\s+weeks?/i.test(freqWord) ? 'fortnightly' : 'weekly';

    const days = daysRaw.split(/,\s*|\s+and\s+/).map(d => d.trim().toLowerCase());
    for (const day of days) {
      if (DAYS_OF_WEEK[day] === undefined) continue;
      const date = nextOccurrence(day);
      if (!date) continue;
      out.push({ bin_type, date, colour, frequency });
      if (frequency === 'fortnightly') break;
    }
  }

  // Fallback simple pattern
  if (out.length === 0) {
    const SIMPLE_RE =
      /([^.]+?),\s*collected\s+every\s+week\s+on\s+(Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday)/gi;
    let sm: RegExpExecArray | null;
    while ((sm = SIMPLE_RE.exec(section)) !== null) {
      const serviceDesc = sm[1].trim();
      const date = nextOccurrence(sm[2].toLowerCase());
      if (!date) continue;
      out.push({
        bin_type: inferBinType(serviceDesc),
        date,
        colour: inferColour(serviceDesc),
        frequency: 'weekly',
      });
    }
  }

  return dedupeCollections(out);
}

export const islingtonAdapter = htmlScrapeAdapter({
  gss_code: GSS_CODE,
  addressUrl: (postcode) => `${BASE_URL}/your-area?Postcode=${encodeURIComponent(postcode)}`,
  parseAddresses,
  collectionUrl: (address) =>
    `${BASE_URL}/your-area?Postcode=${encodeURIComponent(address.postcode)}&Uprn=${encodeURIComponent(address.uprn)}`,
  parseCollections,
  dedupe: false,
});

export { GSS_CODE as ISLINGTON_GSS_CODE };
