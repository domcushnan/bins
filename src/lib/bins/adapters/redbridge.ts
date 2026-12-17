/**
 * London Borough of Redbridge bin day adapter.
 * GSS: E09000026
 *
 * Custom ASP.NET portal on my.redbridge.gov.uk:
 *   1. GET /Shared/SearchAddress?searchText={pc}&commercialOnly=False&searchUkWide=False
 *      → HTML with <a class="item" data-uprn="..." data-address="..."> elements.
 *   2. GET /RecycleRefuse?Uprn={uprn}&Address={display}
 *      → HTML with .refuse-container / .recycle-container / .garden-container /
 *        .food-container sections, each with day-of-week + day-numeric + month divs.
 */

import type { BinAddress, BinCollection } from '../types';
import { htmlScrapeAdapter } from '../factories/html-scrape';
import { dedupeCollections } from '../parsing';

export const GSS_CODE = 'E09000026';

const BASE_URL = 'https://my.redbridge.gov.uk';

const BIN_TYPE_PATTERNS: ReadonlyArray<readonly [RegExp, BinCollection['bin_type']]> = [
  [/food/i, 'food'],
  [/recycl/i, 'recycling'],
  [/garden/i, 'garden'],
  [/glass/i, 'glass'],
  [/clinical|medical/i, 'clinical'],
  [/rubbish|refuse|general|residual|black/i, 'general'],
];

const COLOUR_PATTERNS: ReadonlyArray<readonly [RegExp, string]> = [
  [/black|rubbish|refuse/i, 'black'],
  [/blue|recycl/i, 'blue'],
  [/green|garden/i, 'green'],
  [/brown|food/i, 'brown'],
  [/glass/i, 'clear'],
];

function inferBinType(text: string): BinCollection['bin_type'] {
  for (const [re, t] of BIN_TYPE_PATTERNS) if (re.test(text)) return t;
  return 'other';
}
function inferColour(text: string): string {
  for (const [re, c] of COLOUR_PATTERNS) if (re.test(text)) return c;
  return 'unknown';
}

const MONTHS: Record<string, number> = {
  january: 1, february: 2, march: 3, april: 4, may: 5, june: 6,
  july: 7, august: 8, september: 9, october: 10, november: 11, december: 12,
};

function parseRedbridgeDate(dayNum: string, monthYear: string): string | null {
  const day = parseInt(dayNum.trim(), 10);
  if (isNaN(day)) return null;
  const parts = monthYear.trim().split(/\s+/);
  const month = MONTHS[parts[0]?.toLowerCase() ?? ''];
  if (!month) return null;
  const year = parts[1] ? parseInt(parts[1], 10) : new Date().getFullYear();
  if (isNaN(year)) return null;
  return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

function parseAddresses(html: string, postcode: string): BinAddress[] {
  const out: BinAddress[] = [];
  const itemRe = /<a\s[^>]*class="[^"]*item[^"]*"([^>]*)>/gi;
  let m: RegExpExecArray | null;
  while ((m = itemRe.exec(html)) !== null) {
    const attrs = m[1];
    const uprn = attrs.match(/data-uprn="(\d+)"/)?.[1];
    const display = attrs.match(/data-address="([^"]+)"/)?.[1];
    const pc = attrs.match(/data-postcode="([^"]+)"/)?.[1] ?? postcode;
    const commercial = attrs.match(/data-iscommercial="([^"]+)"/)?.[1];

    if (!uprn || !display) continue;
    if (commercial === 'True' || commercial === 'true') continue;
    out.push({ uprn, display: display.replace(/\s+/g, ' ').trim(), postcode: pc });
  }
  return out;
}

function parseCollections(html: string): BinCollection[] {
  const out: BinCollection[] = [];
  const today = new Date().toISOString().slice(0, 10);

  const SECTIONS: Array<[RegExp, string]> = [
    [/class="[^"]*refuse-container[^"]*"/i, 'Rubbish'],
    [/class="[^"]*recycle-container[^"]*"/i, 'Recycling'],
    [/class="[^"]*garden-container[^"]*"/i, 'Garden Waste'],
    [/class="[^"]*food-container[^"]*"/i, 'Food Waste'],
  ];

  for (const [containerRe, label] of SECTIONS) {
    const start = html.search(containerRe);
    if (start === -1) continue;

    const nextSection = SECTIONS
      .map(([re]) => { const idx = html.search(re); return idx > start ? idx : Infinity; })
      .filter(idx => idx > start)
      .reduce((a, b) => Math.min(a, b), Infinity);
    const section = nextSection === Infinity ? html.slice(start) : html.slice(start, nextSection);

    const dayNumericPatterns = [
      { num: /class="refuse-garden-collection-day-numeric[^"]*"\s*>([\s\S]*?)<\/div>/gi,
        month: /class="refuse-collection-month[^"]*"\s*>([\s\S]*?)<\/div>/gi },
      { num: /class="recycling-garden-collection-day-numeric[^"]*"\s*>([\s\S]*?)<\/div>/gi,
        month: /class="recycling-collection-month[^"]*"\s*>([\s\S]*?)<\/div>/gi },
      { num: /class="garden-garden-collection-day-numeric[^"]*"\s*>([\s\S]*?)<\/div>/gi,
        month: /class="garden-collection-month[^"]*"\s*>([\s\S]*?)<\/div>/gi },
      { num: /class="food-garden-collection-day-numeric[^"]*"\s*>([\s\S]*?)<\/div>/gi,
        month: /class="food-collection-month[^"]*"\s*>([\s\S]*?)<\/div>/gi },
      { num: /class="[^"]*collection-day-numeric[^"]*"\s*>([\s\S]*?)<\/div>/gi,
        month: /class="[^"]*collection-month[^"]*"\s*>([\s\S]*?)<\/div>/gi },
    ];

    let dayNums: string[] = [];
    let months: string[] = [];
    for (const pattern of dayNumericPatterns) {
      const nums: string[] = [];
      const mos: string[] = [];
      let mn: RegExpExecArray | null;

      pattern.num.lastIndex = 0;
      while ((mn = pattern.num.exec(section)) !== null) {
        nums.push(mn[1].replace(/<[^>]+>/g, '').trim());
      }
      pattern.month.lastIndex = 0;
      while ((mn = pattern.month.exec(section)) !== null) {
        mos.push(mn[1].replace(/<[^>]+>/g, '').trim());
      }
      if (nums.length > 0 && nums.length === mos.length) {
        dayNums = nums;
        months = mos;
        break;
      }
    }

    if (dayNums.length === 0) continue;

    const bin_type = inferBinType(label);
    const colour = inferColour(label);
    const dates: string[] = [];
    for (let i = 0; i < dayNums.length; i++) {
      const iso = parseRedbridgeDate(dayNums[i], months[i]);
      if (iso && iso >= today) dates.push(iso);
    }
    if (dates.length === 0) continue;

    let frequency: BinCollection['frequency'] = 'unknown';
    if (dates.length >= 2) {
      const gap = Math.round(
        (new Date(dates[1]).getTime() - new Date(dates[0]).getTime()) / 86400000,
      );
      frequency = gap <= 8 ? 'weekly' : gap <= 16 ? 'fortnightly' : 'monthly';
    }
    for (const date of dates) out.push({ bin_type, date, colour, frequency });
  }

  return dedupeCollections(out);
}

export const redbridgeAdapter = htmlScrapeAdapter({
  gss_code: GSS_CODE,
  addressUrl: (postcode) => {
    const params = new URLSearchParams({
      searchText: postcode,
      commercialOnly: 'False',
      searchUkWide: 'False',
    });
    return `${BASE_URL}/Shared/SearchAddress?${params}`;
  },
  addressRequestInit: () => ({
    headers: {
      'Accept': 'text/html, */*',
      'X-Requested-With': 'XMLHttpRequest',
      'Referer': `${BASE_URL}/RecycleRefuse`,
    },
  }),
  parseAddresses,
  collectionUrl: (address) => {
    const params = new URLSearchParams({ Uprn: address.uprn, Address: address.display });
    return `${BASE_URL}/RecycleRefuse?${params}`;
  },
  collectionRequestInit: () => ({
    headers: { 'Referer': `${BASE_URL}/RecycleRefuse` },
  }),
  parseCollections,
  dedupe: false,
});

export { GSS_CODE as REDBRIDGE_GSS_CODE };
