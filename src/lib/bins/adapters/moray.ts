/**
 * Moray Council bin adapter.
 * GSS: S12000020
 *
 * bindayfinder.moray.gov.uk: postcode → address list → per-route HTML
 * calendar pages keyed by year.
 *
 *   Address: GET /refuse_roads.php?pcode={pc}
 *            → <a href="disp_bins.php?id={routeId}">street\npostcode</a>
 *            (route_id stored in BinAddress.uprn).
 *   Collection: GET /cal_{year}_view.php?id={routeId}
 *               → calendar HTML with CSS-class-tagged day divs
 *                 (B / GPC / GBPC / O codes mapping to bin sets).
 *               Near year-end (Nov+), an extra fetch for year+1 is chained
 *               via async parseCollections.
 */

import {collectionDateKey,londonDateKey} from '../collection-time';
import type { BinAddress, BinCollection } from '../types';
import { htmlScrapeAdapter } from '../factories/html-scrape';

const BASE_URL = 'https://bindayfinder.moray.gov.uk';
const BROWSER_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 ' +
  '(KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36';

interface BinEvent {
  bin_type: BinCollection['bin_type'];
  colour: string;
  label: string;
}

const CLASS_TO_BINS: Record<string, BinEvent[]> = {
  B: [
    { bin_type: 'garden', colour: 'brown', label: 'Brown bin · Food and garden waste' },
  ],
  GPC: [
    { bin_type: 'general',   colour: 'green',  label: 'Green Bin (general waste)' },
    { bin_type: 'recycling', colour: 'purple', label: 'Purple bin · Cans and plastics' },
    { bin_type: 'recycling', colour: 'blue',   label: 'Blue Bin (paper/card)' },
  ],
  GBPC: [
    { bin_type: 'general',   colour: 'green',  label: 'Green Bin (general waste)' },
    { bin_type: 'garden',    colour: 'brown',  label: 'Brown bin · Food and garden waste' },
    { bin_type: 'recycling', colour: 'purple', label: 'Purple bin · Cans and plastics' },
    { bin_type: 'recycling', colour: 'blue',   label: 'Blue Bin (paper/card)' },
  ],
  O: [
    { bin_type: 'glass', colour: 'unknown', label: 'Glass · Orange box or hessian bag' },
  ],
};

// The calendar legend adds the glass container to both combined rounds.
CLASS_TO_BINS.GPOC=[...CLASS_TO_BINS.GPC,...CLASS_TO_BINS.O];
CLASS_TO_BINS.GBPOC=[...CLASS_TO_BINS.GBPC,...CLASS_TO_BINS.O];

const MONTH_NAMES: Record<string, number> = {
  January: 1, February: 2, March: 3, April: 4, May: 5, June: 6,
  July: 7, August: 8, September: 9, October: 10, November: 11, December: 12,
};

const HEADERS = {
  'User-Agent': BROWSER_UA,
  'Accept': 'text/html,application/xhtml+xml',
  'Accept-Language': 'en-GB,en;q=0.9',
  'Referer': `${BASE_URL}/`,
};

export function parseCalendarHtml(html: string, year: number, now=new Date()): BinCollection[] {
  const collections: BinCollection[] = [];
  const today = new Date(londonDateKey(now));
  const cutoff = new Date(today);
  cutoff.setUTCMonth(cutoff.getUTCMonth() + 6);

  const monthRe =
    /<div class='month-header'><h2>([A-Za-z]+)<\/h2><\/div><div class='day-header'>[\s\S]*?<\/div><div class='days-container'>([\s\S]*?<\/div>)<\/div>/g;
  let mm: RegExpExecArray | null;

  while ((mm = monthRe.exec(html)) !== null) {
    const monthNum = MONTH_NAMES[mm[1]];
    if (!monthNum) continue;

    const dayRe = /<div class='([^']*)'>([\s\S]*?)<\/div>/g;
    let dm: RegExpExecArray | null;
    while ((dm = dayRe.exec(mm[2])) !== null) {
      const cssClass = dm[1].trim();
      const dayText = dm[2].replace(/&nbsp;/g, '').trim();
      if (cssClass === 'blank' || !dayText || !/^\d+$/.test(dayText)) continue;
      if (cssClass === '') continue;

      const dayOfMonth = parseInt(dayText, 10);
      const dateStr =
        `${year}-${String(monthNum).padStart(2, '0')}-${String(dayOfMonth).padStart(2, '0')}`;
      const date = new Date(dateStr);
      if (collectionDateKey(dateStr)!==dateStr || date < today || date > cutoff) continue;

      const bins = CLASS_TO_BINS[cssClass];
      if (!bins) continue;
      for (const bin of bins) {
        collections.push({
          bin_type: bin.bin_type,
          date: dateStr,
          colour: bin.colour,
          frequency: bin.bin_type==='garden'?'fortnightly':'three-weekly',
          dateSource:'council',
          notes: bin.label,
        });
      }
    }
  }

  const seen = new Set<string>();
  return collections.filter(c => {
    const key = `${c.date}:${c.bin_type}:${c.colour}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

export const morayAdapter = htmlScrapeAdapter({
  gss_code: 'S12000020',

  addressUrl: (postcode) =>
    `${BASE_URL}/refuse_roads.php?pcode=${encodeURIComponent(postcode)}`,
  addressRequestInit: () => ({ headers: HEADERS }),
  parseAddresses: (html, postcode): BinAddress[] => {
    const out: BinAddress[] = [];
    const re = /href="disp_bins\.php\?id=(\d+)">([\s\S]*?)<\/a>/gi;
    let m: RegExpExecArray | null;
    while ((m = re.exec(html)) !== null) {
      const routeId = m[1];
      const display = m[2].replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim();
      if (routeId && display) {
        out.push({ uprn: routeId, display, postcode });
      }
    }
    return out;
  },

  collectionUrl: (address) => {
    const year = new Date().getFullYear();
    return `${BASE_URL}/cal_${year}_view.php?id=${encodeURIComponent(address.uprn)}`;
  },
  collectionRequestInit: () => ({ headers: HEADERS }),
  parseCollections: async (html, address): Promise<BinCollection[]> => {
    const year = new Date().getFullYear();
    const collections = parseCalendarHtml(html, year);

    // Near year-end, fetch next year's calendar too.
    if (new Date().getMonth() >= 10) {
      const nextYear = year + 1;
      const nextRes = await fetch(
        `${BASE_URL}/cal_${nextYear}_view.php?id=${encodeURIComponent(address.uprn)}`,
        { headers: HEADERS },
      ).catch(() => null);
      if (nextRes?.ok) {
        const nextHtml = await nextRes.text().catch(() => '');
        collections.push(...parseCalendarHtml(nextHtml, nextYear));
      }
    }

    return collections;
  },

  dedupe: false,
});

export const MORAY_GSS_CODE = 'S12000020';
