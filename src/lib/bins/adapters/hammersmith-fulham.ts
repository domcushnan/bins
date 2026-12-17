/**
 * London Borough of Hammersmith and Fulham bin day adapter.
 * GSS: E09000013
 *
 * LocalGov Drupal "bin day lookup" widget on lbhf.gov.uk. Reachable via a
 * simple GET to the results page — the visible form POSTs to itself and is
 * just a thin redirect to:
 *   /bin-recycling-day/results?postcode={pc}&house-number={hn}
 *
 * No form_build_id, cookies, or session handshake required. However, the
 * site returns 404 for clients that present no (or a non-browser) User-Agent
 * — htmlScrapeAdapter / safeFetch already attaches BROWSER_UA, so this
 * adapter "just works" once routed through the factory.
 *
 * Coverage model: LBHF publishes day-of-week schedules per postcode (not per
 * UPRN). The adapter therefore returns a single virtual address keyed by
 * postcode and emits next-occurrence dates for each service.
 *
 * Result HTML shape (post-2026 site redesign):
 *   <div class="nearest-search-results">
 *     <p><strong>Your bin collection days are:</strong></p>
 *     <ol>
 *       <li><a href="/recycling" ...>Saturday and Wednesday - Recycling</a></li>
 *       <li><a href="/waste" ...>Saturday and Wednesday - Waste</a></li>
 *     </ol>
 *   </div>
 *
 * Multi-day services are split on " and " / ", ". Out-of-borough postcodes
 * return the page without `nearest-search-results` and with a "No results
 * were found…" message; we treat both signals as empty.
 */

import type { BinAddress, BinCollection } from '../types';
import { htmlScrapeAdapter } from '../factories/html-scrape';
import { dedupeCollections, normalisePostcode } from '../parsing';

const GSS_CODE = 'E09000013';
const BASE_URL = 'https://www.lbhf.gov.uk';
const RESULTS_PATH = '/bin-recycling-day/results';

function buildResultsUrl(postcode: string, houseNumber = ''): string {
  const params = new URLSearchParams({
    postcode,
    'house-number': houseNumber,
  });
  return `${BASE_URL}${RESULTS_PATH}?${params.toString()}`;
}

const BIN_TYPE_PATTERNS: ReadonlyArray<readonly [RegExp, BinCollection['bin_type']]> = [
  [/food/i, 'food'],
  [/recycl/i, 'recycling'],
  [/garden|green\s+waste/i, 'garden'],
  [/glass/i, 'glass'],
  [/clinical|medical/i, 'clinical'],
  [/waste|rubbish|refuse|domestic|general/i, 'general'],
];

const COLOUR_PATTERNS: ReadonlyArray<readonly [RegExp, string]> = [
  [/food/i, 'brown'],
  [/recycl/i, 'blue'],
  [/garden/i, 'green'],
  [/glass/i, 'clear'],
  [/waste|rubbish|refuse|general/i, 'black'],
];

function inferBinType(text: string): BinCollection['bin_type'] {
  for (const [re, t] of BIN_TYPE_PATTERNS) if (re.test(text)) return t;
  return 'other';
}
function inferColour(text: string): string {
  for (const [re, c] of COLOUR_PATTERNS) if (re.test(text)) return c;
  return 'unknown';
}

const DAYS: Record<string, number> = {
  monday: 0, tuesday: 1, wednesday: 2, thursday: 3,
  friday: 4, saturday: 5, sunday: 6,
};

function nextOccurrence(dayName: string, now: Date = new Date()): string {
  const dayIdx = DAYS[dayName.toLowerCase()];
  if (dayIdx === undefined) return '';
  const todayIdx = (now.getDay() + 6) % 7;
  const daysUntil = (dayIdx - todayIdx + 7) % 7;
  const target = new Date(now);
  target.setDate(now.getDate() + (daysUntil === 0 ? 7 : daysUntil));
  return target.toISOString().slice(0, 10);
}

/** Strip HTML tags and collapse whitespace from a fragment. */
function textify(html: string): string {
  return html
    .replace(/<[^>]+>/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&nbsp;/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Does the response indicate a valid in-borough lookup?
 * "nearest-search-results" wraps the result list when the postcode is served;
 * absent (or paired with "No results were found") means out-of-borough.
 */
function hasResults(html: string): boolean {
  if (!html.includes('nearest-search-results')) return false;
  if (/no results were found/i.test(html)) return false;
  return true;
}

function parseCollections(html: string): BinCollection[] {
  const idx = html.indexOf('nearest-search-results');
  if (idx === -1) return [];

  // Bound the slice — enough to capture the <ol>…</ol> but not the rest of
  // the page (the missed-collections block follows it).
  const section = html.slice(idx, idx + 4000);
  if (/no results were found/i.test(section)) return [];

  const out: BinCollection[] = [];
  const itemRe = /<li[^>]*>([\s\S]*?)<\/li>/gi;
  let m: RegExpExecArray | null;
  while ((m = itemRe.exec(section)) !== null) {
    const text = textify(m[1]);
    if (!text) continue;

    // Format: "Saturday and Wednesday - Recycling" (en-dash also seen).
    const parts = text.split(/\s+[-–]\s+/);
    if (parts.length < 2) continue;
    const dayPart = parts[0].trim();
    const serviceDesc = parts.slice(1).join(' - ').trim();
    if (!dayPart || !serviceDesc) continue;

    // Multi-day services: "Saturday and Wednesday", "Tuesday, Friday", etc.
    const dayNames = dayPart
      .split(/\s+and\s+|\s*,\s*|\s*&\s*/i)
      .map(d => d.trim())
      .filter(d => DAYS[d.toLowerCase()] !== undefined);
    if (dayNames.length === 0) continue;

    const bin_type = inferBinType(serviceDesc);
    const colour = inferColour(serviceDesc);
    // LBHF schedules are weekly per service (multi-day means twice-weekly).
    const frequency: BinCollection['frequency'] = 'weekly';

    for (const day of dayNames) {
      const date = nextOccurrence(day);
      if (!date) continue;
      out.push({ bin_type, date, colour, frequency });
    }
  }
  return dedupeCollections(out);
}

export const hammersmithFulhamAdapter = htmlScrapeAdapter({
  gss_code: GSS_CODE,

  // Address lookup: probe the results page; if the response has a result
  // block, return a single virtual address keyed by postcode (LBHF data is
  // street/area-level, not per-UPRN).
  addressUrl: (postcode) => buildResultsUrl(postcode),
  parseAddresses: (html, postcode): BinAddress[] => {
    if (!hasResults(html)) return [];
    const normalised = normalisePostcode(postcode);
    return [{ uprn: normalised, display: normalised, postcode: normalised }];
  },

  // Collection lookup: re-request the same results URL using the virtual
  // address's postcode and parse the day-of-week list.
  collectionUrl: (address) => buildResultsUrl(address.postcode),
  parseCollections,

  // The factory already dedupes; we also dedupe inside parseCollections to
  // keep behaviour stable if collectionRetry is ever added.
  dedupe: false,
});

export { GSS_CODE as HAMMERSMITH_FULHAM_GSS_CODE };
