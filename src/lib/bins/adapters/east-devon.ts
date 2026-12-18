/**
 * East Devon District Council bin day adapter.
 * GSS: E07000040
 *
 * The "When is my bin collected?" page on eastdevon.gov.uk drives a jQuery
 * autocomplete backed by a JSON address finder (see _devon-address-finder):
 *
 *   1. GET /repositories/hidden-pages/address-finder/?qtype=bins&term={postcode}
 *      → [{ label, UPRN, Results }]
 *   2. GET /recycling-and-waste/recycling-waste-information/when-is-my-bin-collected/
 *          future-collections-calendar/?UPRN={uprn}
 *      → an HTML list of the next few months: month headings
 *        (<li class="eventmonth"><h2>December 2026</h2></li>) followed by one
 *        <li> per collection day ("22 Tuesday") holding a span per service
 *        (collection-recycling, collection-rubbish, collection-garden).
 *
 * "Recycling and food waste" is one round but two containers, so it becomes a
 * recycling and a food entry.
 */

import type { BinAdapter } from './base';
import type { BinAddress, BinCollection } from '../types';
import { dedupeCollections, redactUrl, safeFetch } from '../parsing';
import { devonFinderLookup, londonToday, stripTags } from './_devon-address-finder';

const GSS_CODE = 'E07000040';
const HOST = 'eastdevon.gov.uk';
const CALENDAR_URL =
  `https://${HOST}/recycling-and-waste/recycling-waste-information/when-is-my-bin-collected/future-collections-calendar/`;
const TAG = 'east-devon';

const MONTHS: Record<string, number> = {
  january: 1, february: 2, march: 3, april: 4, may: 5, june: 6,
  july: 7, august: 8, september: 9, october: 10, november: 11, december: 12,
};

function servicesFor(label: string): Array<Pick<BinCollection, 'bin_type' | 'colour'> & { notes: string }> {
  const l = label.toLowerCase();
  if (/recycl/.test(l) && /food/.test(l)) {
    return [
      { bin_type: 'recycling', colour: 'unknown', notes: 'Recycling' },
      { bin_type: 'food', colour: 'unknown', notes: 'Food waste' },
    ];
  }
  if (/food/.test(l)) return [{ bin_type: 'food', colour: 'unknown', notes: label }];
  if (/recycl/.test(l)) return [{ bin_type: 'recycling', colour: 'unknown', notes: label }];
  if (/green waste|garden/.test(l)) return [{ bin_type: 'garden', colour: 'green', notes: label }];
  if (/rubbish|refuse|general/.test(l)) return [{ bin_type: 'general', colour: 'unknown', notes: label }];
  return [{ bin_type: 'other', colour: 'unknown', notes: label }];
}

/** Parse the future-collections calendar page. */
export function parseEastDevonCalendar(html: string, now: Date = new Date()): BinCollection[] {
  const today = londonToday(now);
  const out: BinCollection[] = [];
  let year = 0;
  let month = 0;
  for (const m of html.matchAll(/<li\b([^>]*)>([\s\S]*?)<\/li>/gi)) {
    const attrs = m[1];
    const inner = m[2];
    if (/eventmonth/i.test(attrs)) {
      const head = /([A-Za-z]+)\s+(\d{4})/.exec(stripTags(inner));
      const mon = head ? MONTHS[head[1].toLowerCase()] : undefined;
      if (head && mon) {
        month = mon;
        year = Number(head[2]);
      }
      continue;
    }
    const dayMatch = /class="[^"]*collectiondate[^"]*"[^>]*>\s*(\d{1,2})\b/i.exec(inner);
    if (!dayMatch || !month) continue;
    const day = Number(dayMatch[1]);
    const date = `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
    if (date < today) continue;
    for (const s of inner.matchAll(/class="collection-[a-z]+"[^>]*>([^<]+)</gi)) {
      const label = stripTags(s[1]);
      if (!label) continue;
      for (const svc of servicesFor(label)) {
        out.push({ ...svc, date, frequency: 'unknown' });
      }
    }
  }
  return dedupeCollections(out).sort((a, b) => a.date.localeCompare(b.date));
}

export const eastDevonAdapter: BinAdapter = {
  async lookupAddresses(postcode: string): Promise<BinAddress[]> {
    return devonFinderLookup(HOST, postcode, 'East Devon');
  },

  async getCollections(address: BinAddress): Promise<BinCollection[]> {
    const url = `${CALENDAR_URL}?UPRN=${encodeURIComponent(address.uprn)}`;
    const res = await safeFetch(url, { tag: TAG });
    if (!res || !res.ok) {
      throw new Error(`East Devon calendar HTTP ${res?.status ?? 'no response'} (${redactUrl(url)})`);
    }
    const html = await res.text();
    if (!/class="[^"]*collections[^"]*"/i.test(html)) {
      throw new Error('East Devon calendar: unexpected page');
    }
    return parseEastDevonCalendar(html);
  },
};

export { GSS_CODE as EAST_DEVON_GSS_CODE };
