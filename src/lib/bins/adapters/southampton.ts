/**
 * Southampton City Council bin day adapter.
 * GSS: E06000045
 *
 * /whereilive/waste-calendar?UPRN={uprn} returns parseable HTML inside
 * a #PropWasteCalendar div. Address lookup on /whereilive/* is blocked
 * by Imperva Incapsula from server IPs, so lookupAddresses returns a
 * manual UPRN prompt; getCollections guards against the
 * placeholder shape and against Incapsula 200-with-tiny-body responses.
 */

import { parseUkDate, dedupeCollections } from '../parsing';
import type { BinAdapter } from './base';
import type { BinAddress, BinCollection } from '../types';
import { htmlScrapeAdapter } from '../factories/html-scrape';

const GSS_CODE = 'E06000045';

const CALENDAR_URL = 'https://www.southampton.gov.uk/whereilive/waste-calendar';

const BROWSER_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 ' +
  '(KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36';

const BIN_TYPE_MAP: Array<
  [RegExp, BinCollection['bin_type'], string, BinCollection['frequency']]
> = [
  [/food\s*waste/i,    'food',      'green',  'weekly'],
  [/garden\s*waste/i,  'garden',    'brown',  'fortnightly'],
  [/glass/i,           'glass',     'purple', 'weekly'],
  [/general\s*waste/i, 'general',   'black',  'fortnightly'],
  [/recycling/i,       'recycling', 'blue',   'weekly'],
];

function resolveServiceLabel(label: string): {
  bin_type: BinCollection['bin_type'];
  colour: string;
  frequency: BinCollection['frequency'];
} {
  for (const [re, bin_type, colour, frequency] of BIN_TYPE_MAP) {
    if (re.test(label)) return { bin_type, colour, frequency };
  }
  return { bin_type: 'other', colour: 'unknown', frequency: 'unknown' };
}

const MONTHS: Record<string, string> = {
  january: '01', february: '02', march: '03', april: '04',
  may: '05', june: '06', july: '07', august: '08',
  september: '09', october: '10', november: '11', december: '12',
  jan: '01', feb: '02', mar: '03', apr: '04',
  jun: '06', jul: '07', aug: '08',
  sep: '09', oct: '10', nov: '11', dec: '12',
};

function parseDate(raw: string): string | null {
  const trimmed = raw.trim();
  const slash = trimmed.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  if (slash) return `${slash[3]}-${slash[2].padStart(2, '0')}-${slash[1].padStart(2, '0')}`;
  const named = trimmed.match(/^(\d{1,2})\s+([A-Za-z]+)\s+(\d{4})$/);
  if (named) {
    const mo = MONTHS[named[2].toLowerCase()];
    if (mo) return `${named[3]}-${mo}-${named[1].padStart(2, '0')}`;
  }
  return null;
}

// The embedded calendar uses US dates even on the UK site. Extract data
// from literal event pairs only. Never evaluate the council's scripts.
export function parseSouthamptonHtml(html: string): BinCollection[] {
  const rows: BinCollection[] = [];
  const event = /\{\s*title:\s*'<img[^']*?alt="([^"]+)"[^']*'\s*,\s*start:\s*'(\d{1,2})\/(\d{1,2})\/(\d{4})\s+[^']*'/gi;
  for (const [,label,month,day,year] of html.matchAll(event)) {
    const date = parseUkDate(year + '-' + month.padStart(2,'0') + '-' + day.padStart(2,'0'));
    const { bin_type, colour } = resolveServiceLabel(label);
    if (date && bin_type !== 'other') rows.push({ date, bin_type, colour, frequency: 'unknown', notes: label });
  }
  if (rows.length) return dedupeCollections(rows);
  if (html.includes('_Incapsula_Resource') || html.length < 2000) return [];
  const calMatch = html.match(/<div[^>]+id="PropWasteCalendar"[^>]*>([\s\S]*?)<\/div>/i);
  if (!calMatch) return [];
  const calHtml = calMatch[1];
  if (/could not find any residential bin events/i.test(calHtml)) return [];

  const plainText = calHtml
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(?:td|th|tr|li|p|div|h[1-6])\b[^>]*>/gi, '\n')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&nbsp;/g, ' ')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/\s*\n\s*/g, '\n')
    .trim();

  const collections: BinCollection[] = [];
  const seen = new Set<string>();
  const lines = plainText.split(/\n+/).map(l => l.trim()).filter(Boolean);

  let currentType: ReturnType<typeof resolveServiceLabel> | null = null;
  for (const line of lines) {
    const serviceMatch = BIN_TYPE_MAP.find(([re]) => re.test(line) && line.length < 30);
    if (serviceMatch) {
      currentType = resolveServiceLabel(line);
      continue;
    }
    if (!currentType) continue;

    const dateTokens = line.split(/[,\s]+/);
    for (let i = 0; i < dateTokens.length; i++) {
      const iso = parseDate(dateTokens[i]);
      if (iso) {
        const key = `${iso}:${currentType.bin_type}`;
        if (!seen.has(key)) {
          seen.add(key);
          collections.push({
            bin_type: currentType.bin_type,
            date: iso,
            colour: currentType.colour,
            frequency: currentType.frequency,
          });
        }
      } else if (i + 1 < dateTokens.length) {
        const iso2 = parseDate(`${dateTokens[i]}/${dateTokens[i + 1]}`);
        if (iso2) {
          const key = `${iso2}:${currentType.bin_type}`;
          if (!seen.has(key)) {
            seen.add(key);
            collections.push({
              bin_type: currentType.bin_type,
              date: iso2,
              colour: currentType.colour,
              frequency: currentType.frequency,
            });
          }
          i++;
        }
      }
    }
  }

  // Fallback: regex scan for service+date pairs.
  if (collections.length === 0) {
    const serviceLabels = '(?:Glass|Recycling|General Waste|Garden Waste|Food Waste)';
    const datePattern = '\\d{1,2}/\\d{1,2}/\\d{4}';
    const pairRe = new RegExp(
      `(${serviceLabels})[^\\d]*(?:${datePattern}[^\\d]*)*?(${datePattern})`,
      'gi',
    );
    let m: RegExpExecArray | null;
    while ((m = pairRe.exec(plainText)) !== null) {
      const { bin_type, colour, frequency } = resolveServiceLabel(m[1]);
      const iso = parseDate(m[2]);
      if (iso) {
        const key = `${iso}:${bin_type}`;
        if (!seen.has(key)) {
          seen.add(key);
          collections.push({ bin_type, date: iso, colour, frequency });
        }
      }
    }
  }

  collections.sort((a, b) => a.date.localeCompare(b.date));
  return collections;
}

const collectionImpl = htmlScrapeAdapter({
  gss_code: GSS_CODE,

  addressUrl: () => CALENDAR_URL,
  parseAddresses: () => [],

  collectionUrl: (address) => `${CALENDAR_URL}?UPRN=${encodeURIComponent(address.uprn)}`,
  collectionRequestInit: () => ({
    headers: {
      'User-Agent': BROWSER_UA,
      'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
      'Accept-Language': 'en-GB,en;q=0.5',
    },
  }),
  parseCollections: (html): BinCollection[] => parseSouthamptonHtml(html),

  dedupe: false,
});

export const southamptonAdapter: BinAdapter = {
  async lookupAddresses(postcode: string): Promise<BinAddress[]> {
    const pc = postcode.trim().toUpperCase().replace(/\s+/, ' ');
    return [{ uprn: '', display: 'Enter your UPRN', postcode: pc }];
  },
  async getCollections(address: BinAddress): Promise<BinCollection[]> {
    if (!/^\d{6,}$/.test(address.uprn)) return [];
    return collectionImpl.getCollections(address);
  },
};

export { GSS_CODE as SOUTHAMPTON_GSS_CODE };
