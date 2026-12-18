/**
 * Peterborough City Council bin day adapter.
 * GSS: E06000031
 *
 * SocietyWorks (Wasteworks) platform but with an unusual URL shape:
 *   1. POST /waste/ with postcode={pc} → HTML with <option value="{POSTCODE}:{UPRN}">
 *      address pickers.
 *   2. GET  /waste/{postcode-no-space}:{uprn}/calendar.ics → iCalendar feed.
 *
 * Reuses _societyworks.parseIcsCollections (same upstream feed format as
 * Sutton/Kingston/Merton — just a different per-council URL pattern).
 */

import type { BinAddress, BinCollection } from '../types';
import { htmlScrapeAdapter } from '../factories/html-scrape';
import { dedupeCollections } from '../parsing';
import { parseIcsCollections } from './_societyworks';

export const GSS_CODE = 'E06000031';
const BASE_URL = 'https://report.peterborough.gov.uk/waste';

function parseAddresses(html: string, postcode: string): BinAddress[] {
  const out: BinAddress[] = [];
  const seen = new Set<string>();

  // Primary: <option value="POSTCODE:UPRN">Address text</option> from the picker.
  // (Earlier draft tried matching /waste/X:UPRN/calendar.ics on the address page,
  // but those URLs only appear after picking an address — not on the postcode
  // response — so that regex was dead code and has been removed.)
  const optRe = /<option\s+value="[^"]*:(\d+)"[^>]*>([^<]+)<\/option>/gi;
  let m: RegExpExecArray | null;
  while ((m = optRe.exec(html)) !== null) {
    if (seen.has(m[1])) continue;
    seen.add(m[1]);
    out.push({ uprn: m[1], display: m[2].replace(/&amp;/g, '&').trim(), postcode });
  }
  if (out.length > 0) return out;

  // Fallback: UPRN in form hidden / data attributes.
  const uprnRe = /[Uu][Pp][Rr][Nn][^"']*["'](\d{10,12})["']/g;
  while ((m = uprnRe.exec(html)) !== null) {
    if (seen.has(m[1])) continue;
    seen.add(m[1]);
    out.push({ uprn: m[1], display: `UPRN ${m[1]}`, postcode });
  }
  return out;
}

// The local calendar names only capacity and colour. Colour conventions
// differ across WasteWorks councils, so classify before shared deduplication.
export function peterboroughCalendar(ics: string) {
  const dates = parseIcsCollections(ics, summary => {
    if (/^Empty Bin \d+L Green$/i.test(summary)) return 'recycling';
    if (/^Empty Bin \d+L Black$/i.test(summary)) return 'general';
  });
  return dedupeCollections(clipWindow(dates));
}

function clipWindow(collections: BinCollection[]): BinCollection[] {
  const today = new Date().toISOString().slice(0, 10);
  const cutoff = new Date();
  cutoff.setDate(cutoff.getDate() + 56);
  const cutoffStr = cutoff.toISOString().slice(0, 10);
  return collections.filter(c => c.date >= today && c.date <= cutoffStr);
}

export const peterboroughAdapter = htmlScrapeAdapter({
  gss_code: GSS_CODE,
  addressUrl: () => `${BASE_URL}/`,
  addressRequestInit: (postcode) => ({
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ postcode }).toString(),
  }),
  parseAddresses,
  collectionUrl: (address) =>
    `${BASE_URL}/${encodeURIComponent(address.postcode.replace(/\s+/g, ''))}:${encodeURIComponent(address.uprn)}/calendar.ics`,
  collectionRequestInit: () => ({ headers: { 'Accept': 'text/calendar, */*' } }),
  parseCollections: peterboroughCalendar,
  baseHeaders: { 'Origin': 'https://report.peterborough.gov.uk', 'Referer': `${BASE_URL}/` },
  dedupe: false,
});

export { GSS_CODE as PETERBOROUGH_GSS_CODE };
