/**
 * London Borough of Bexley bin day adapter.
 * GSS: E09000004
 *
 * SocietyWorks WasteWorks platform:
 *   1. POST /waste with postcode={pc} → HTML <option> dropdown
 *   2. GET /waste/{uprn}?page_loading=1 with x-requested-with: fetch
 *      → HTML; may return loading spinner — retry-while loading via factory.
 *   3. One collection per service block, read from its "Next collection"
 *      row and typed from the block's own heading.
 */

import type { BinAddress, BinCollection } from '../types';
import { htmlScrapeAdapter } from '../factories/html-scrape';
import { load } from 'cheerio';
import { parseUkDate } from '../parsing';
import { londonDateKey } from '../collection-time';

const GSS_CODE = 'E09000004';
const BASE_URL = 'https://waste.bexley.gov.uk/waste';

// Typed from the heading subtitle ("Food waste", "Non-recyclable waste",
// "Paper and card", ...). Order matters: "Non-recyclable" must not read as
// recycling, and "food and drinks cans" on a mixed sack is not food waste.
function binTypeOf(subtitle: string): BinCollection['bin_type'] {
  const t = subtitle.toLowerCase();
  if (/non.?recycl|residual|rubbish|refuse|general/.test(t)) return 'general';
  if (/^food/.test(t)) return 'food';
  if (/garden/.test(t)) return 'garden';
  if (/paper|card|plastic|cans|glass|recycl/.test(t)) return 'recycling';
  if (/clinical|sharps/.test(t)) return 'clinical';
  return 'other';
}

// Colour from the container label ("Blue Lidded Wheelie Bin", "Clear Sacks").
function colourOf(label: string): string {
  const m = label.toLowerCase().match(/\b(black|blue|brown|green|white|grey|purple|red|clear)\b/);
  return m ? m[1] : 'unknown';
}

function parseAddresses(html: string, postcode: string): BinAddress[] {
  const out: BinAddress[] = [];
  const re = /<option\s+value="(\d+)"[^>]*>([^<]+)<\/option>/gi;
  let m: RegExpExecArray | null;
  while ((m = re.exec(html)) !== null) {
    const display = m[2].trim().replace(/\s+/g, ' ');
    if (m[1] && display) out.push({ uprn: m[1], display, postcode });
  }
  return out;
}

/**
 * Each service is one `.waste-service-grid` block holding an h3 name (with a
 * subtitle such as "Food waste") and a summary list whose "Next collection"
 * row carries the date. Past dates (London time) are dropped.
 */
export function parseCollections(html: string, now: Date = new Date()): BinCollection[] {
  const $ = load(html);
  const today = londonDateKey(now);
  const out: BinCollection[] = [];
  $('.waste-service-grid').each((_, grid) => {
    const block = $(grid);
    const h3 = block.find('h3.waste-service-name').first();
    const subtitle = h3.find('.waste-service-subtitle').text().replace(/\s+/g, ' ').trim();
    const label = h3.clone().children('.waste-service-subtitle').remove().end().text().replace(/\s+/g, ' ').trim();
    if (!label) return;
    const name = subtitle ? `${label} (${subtitle})` : label;
    let next = '';
    let freq = '';
    block.find('dt').each((__, dt) => {
      const key = $(dt).text().replace(/\s+/g, ' ').trim();
      const val = $(dt).next('dd').text().replace(/\s+/g, ' ').trim();
      if (/^Next collection$/i.test(key)) next = val;
      else if (/^Frequency$/i.test(key)) freq = val;
    });
    const raw = next.match(/\b\d{1,2}(?:st|nd|rd|th)?\s+[A-Za-z]+\s+\d{4}\b/)?.[0];
    const date = raw ? parseUkDate(raw, now) : null;
    if (!date || date < today) return;
    const f = freq.toLowerCase();
    const frequency: BinCollection['frequency'] = /weekly/.test(f)
      ? 'weekly'
      : /fortnight|alternate|two weeks|2 weeks/.test(f) ? 'fortnightly'
      : /month|4 weeks|four weeks/.test(f) ? 'monthly' : 'unknown';
    out.push({ bin_type: binTypeOf(subtitle || label), date, colour: colourOf(label), frequency, notes: name });
  });
  // Paper and plastics can share a date and a bin_type, so key on the service.
  const seen = new Set<string>();
  return out.filter(c => {
    const key = `${c.date}|${c.notes}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

export const bexleyAdapter = htmlScrapeAdapter({
  gss_code: GSS_CODE,
  addressUrl: () => BASE_URL,
  addressRequestInit: (postcode) => ({
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: `postcode=${encodeURIComponent(postcode)}`,
  }),
  parseAddresses,
  collectionUrl: (address) => `${BASE_URL}/${encodeURIComponent(address.uprn)}?page_loading=1`,
  collectionRequestInit: () => ({ headers: { 'x-requested-with': 'fetch' } }),
  parseCollections: html => parseCollections(html),
  baseHeaders: { 'Origin': 'https://waste.bexley.gov.uk', 'Referer': 'https://waste.bexley.gov.uk/' },
  collectionRetry: {
    whileMatches: /loading-indicator|Loading\.\.\./i,
    attempts: 5,
    delayMs: 3000,
  },
  dedupe: false,
});

export { GSS_CODE as BEXLEY_GSS_CODE };
