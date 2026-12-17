/**
 * Central Bedfordshire Council bin day adapter.
 * GSS: E06000056
 *
 * The council moved to LocalGov Drupal's waste-collection module in late 2026
 * (the old /info/163/... form now 404s). Both steps are plain GETs:
 *
 *   1. GET /waste-and-recycling/waste-collection-schedule/find?postcode={pc}
 *        → <select name="uprn"> with one <option value="{uprn}"> per address
 *   2. GET /waste-and-recycling/waste-collection-schedule/download/{uprn}
 *        → iCalendar; one VEVENT per collection day, SUMMARY like
 *          "Refuse (black bin) and food waste collections" or
 *          "Recycling and food waste collections".
 */

import type { BinAddress, BinCollection } from '../types';
import { htmlScrapeAdapter } from '../factories/html-scrape';
import { dedupeCollections } from '../parsing';

export const GSS_CODE = 'E06000056';

const BASE_URL = 'https://www.centralbedfordshire.gov.uk/waste-and-recycling/waste-collection-schedule';

function decodeEntities(s: string): string {
  return s
    .replace(/&amp;/g, '&')
    .replace(/&#0?39;|&apos;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&#\d+;/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function parseCentralBedsAddresses(html: string, postcode: string): BinAddress[] {
  const select = html.match(/<select[^>]*name="uprn"[^>]*>([\s\S]*?)<\/select>/i);
  if (!select) return [];
  const out: BinAddress[] = [];
  const optRe = /<option\s+value=['"](\d+)['"][^>]*>([^<]+)<\/option>/gi;
  let m: RegExpExecArray | null;
  while ((m = optRe.exec(select[1])) !== null) {
    const uprn = m[1];
    const display = decodeEntities(m[2]);
    if (uprn && uprn !== '0' && display) out.push({ uprn, display, postcode });
  }
  return out;
}

/** Map one calendar SUMMARY to the bins collected that day. */
function binsForSummary(summary: string): Array<Pick<BinCollection, 'bin_type' | 'colour'>> {
  const out: Array<Pick<BinCollection, 'bin_type' | 'colour'>> = [];
  if (/garden/i.test(summary)) out.push({ bin_type: 'garden', colour: 'green' });
  if (/recycl/i.test(summary)) out.push({ bin_type: 'recycling', colour: 'blue' });
  if (/refuse|black bin|rubbish|general|domestic/i.test(summary)) {
    out.push({ bin_type: 'general', colour: 'black' });
  }
  if (/food/i.test(summary)) out.push({ bin_type: 'food', colour: 'green' });
  if (out.length === 0) out.push({ bin_type: 'other', colour: 'unknown' });
  return out;
}

export function parseCentralBedsIcs(ics: string, now: Date = new Date()): BinCollection[] {
  if (!ics.includes('BEGIN:VCALENDAR')) return [];
  const lines = ics.replace(/\r?\n[ \t]/g, '').split(/\r?\n/);

  const today = now.toISOString().slice(0, 10);
  const cutoff = new Date(now);
  cutoff.setDate(cutoff.getDate() + 56);
  const cutoffStr = cutoff.toISOString().slice(0, 10);

  const out: BinCollection[] = [];
  let inEvent = false;
  let summary = '';
  let dtstart = '';
  for (const line of lines) {
    if (line === 'BEGIN:VEVENT') { inEvent = true; summary = ''; dtstart = ''; continue; }
    if (line === 'END:VEVENT') {
      inEvent = false;
      const d = dtstart.match(/^(\d{4})(\d{2})(\d{2})/);
      if (!summary || !d) continue;
      const iso = `${d[1]}-${d[2]}-${d[3]}`;
      if (iso < today || iso > cutoffStr) continue;
      for (const bin of binsForSummary(summary)) {
        out.push({
          ...bin,
          date: iso,
          frequency: bin.bin_type === 'food' ? 'weekly' : 'fortnightly',
          notes: summary,
        });
      }
      continue;
    }
    if (!inEvent) continue;
    if (line.startsWith('SUMMARY')) summary = line.slice(line.indexOf(':') + 1).trim();
    else if (line.startsWith('DTSTART')) dtstart = line.slice(line.lastIndexOf(':') + 1).trim();
  }
  return dedupeCollections(out).sort((a, b) => a.date.localeCompare(b.date));
}

export const centralBedfordshireAdapter = htmlScrapeAdapter({
  gss_code: GSS_CODE,
  addressUrl: (postcode) => `${BASE_URL}/find?postcode=${encodeURIComponent(postcode)}`,
  parseAddresses: parseCentralBedsAddresses,
  collectionUrl: (address) => `${BASE_URL}/download/${encodeURIComponent(address.uprn)}`,
  parseCollections: (ics) => parseCentralBedsIcs(ics),
  baseHeaders: { 'Accept': 'text/html,text/calendar;q=0.9,*/*;q=0.8' },
  dedupe: false,
});

export { GSS_CODE as CENTRAL_BEDFORDSHIRE_GSS_CODE };
