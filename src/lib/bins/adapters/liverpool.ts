/**
 * Liverpool City Council bin day adapter.
 * GSS: E08000012
 *
 * Hybrid pembrokeshire-pattern adapter on liverpool.gov.uk:
 *   1. GET /Address/GetAddressesByPostcode/?postcode={pc}
 *      → JSON [{ uprn, addressLines, postcode }]
 *   2. GET /Bins/BinDatesTable?UPRN={uprn}&HideGreenBin=False&ShowTable=True
 *      → HTML <table> with <th>{type}</th><td>{date}</td>… per row.
 *      Liverpool dates often omit the year ("Friday, 15th May") — inferred
 *      from current calendar position.
 */

import type { BinAddress, BinCollection } from '../types';
import type { BinAdapter } from './base';
import { jsonApiAdapter } from '../factories/json-api';
import { htmlScrapeAdapter } from '../factories/html-scrape';

export const LIVERPOOL_GSS_CODE = 'E08000012';

const BASE = 'https://liverpool.gov.uk';
const REFERER = `${BASE}/bins-and-recycling/bin-collection-dates/`;

interface LiverpoolAddress { uprn: string; addressLines: string; postcode?: string }

const BIN_TYPE_PATTERNS: ReadonlyArray<readonly [RegExp, BinCollection['bin_type']]> = [
  [/recycl/i, 'recycling'],
  [/green|garden/i, 'garden'],
  [/food/i, 'food'],
  [/glass/i, 'glass'],
  [/clinical|medical/i, 'clinical'],
  [/general|refuse|rubbish|residual|black|grey|purple/i, 'general'],
];

const COLOUR_PATTERNS: ReadonlyArray<readonly [RegExp, string]> = [
  [/black/i, 'black'],
  [/blue|recycl/i, 'blue'],
  [/green|garden/i, 'green'],
  [/brown|food/i, 'brown'],
  [/grey|gray|silver/i, 'grey'],
  [/purple/i, 'purple'],
  [/red/i, 'red'],
  [/yellow/i, 'yellow'],
];

function inferBinType(text: string): BinCollection['bin_type'] {
  for (const [re, t] of BIN_TYPE_PATTERNS) if (re.test(text)) return t;
  return 'other';
}
function inferColour(text: string): string {
  for (const [re, c] of COLOUR_PATTERNS) if (re.test(text)) return c;
  return 'unknown';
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
  const withYear = raw.match(/(\d{1,2})(?:st|nd|rd|th)?\s+([A-Za-z]+)\s+(\d{4})/i);
  if (withYear) {
    const moNum = MONTHS[withYear[2].toLowerCase()];
    if (moNum) return `${withYear[3]}-${moNum}-${withYear[1].padStart(2, '0')}`;
  }

  const noYear = raw.match(/(\d{1,2})(?:st|nd|rd|th)?\s+([A-Za-z]+)/i);
  if (noYear) {
    const moNum = MONTHS[noYear[2].toLowerCase()];
    if (moNum) {
      const today = new Date();
      const curYear = today.getFullYear();
      const year = parseInt(moNum, 10) < (today.getMonth() + 1) ? curYear + 1 : curYear;
      return `${year}-${moNum}-${noYear[1].padStart(2, '0')}`;
    }
  }

  const slash = raw.match(/(\d{1,2})\/(\d{1,2})\/(\d{4})/);
  if (slash) return `${slash[3]}-${slash[2].padStart(2, '0')}-${slash[1].padStart(2, '0')}`;
  return null;
}

const addressLookup = jsonApiAdapter({
  gss_code: LIVERPOOL_GSS_CODE,
  addressUrl: (postcode) =>
    `${BASE}/Address/GetAddressesByPostcode/?postcode=${encodeURIComponent(postcode)}`,
  parseAddresses: (json, postcode): BinAddress[] => {
    if (!Array.isArray(json)) return [];
    return (json as LiverpoolAddress[])
      .filter(a => a.uprn)
      .map(a => ({
        uprn: String(a.uprn),
        display: String(a.addressLines ?? a.uprn).replace(/<[^>]+>/g, '').trim(),
        postcode: String(a.postcode ?? postcode),
      }));
  },
  collectionUrl: () => '',
  parseCollections: () => [],
  requestInit: { headers: { 'Accept': 'application/json', 'Referer': REFERER } },
});

function parseCollectionTable(html: string): BinCollection[] {
  const out: BinCollection[] = [];
  const rowRe = /<tr[^>]*>([\s\S]*?)<\/tr>/gi;
  let row: RegExpExecArray | null;
  while ((row = rowRe.exec(html)) !== null) {
    const thMatch = row[1].match(/<th[^>]*>([\s\S]*?)<\/th>/i);
    if (!thMatch) continue;
    const rawType = thMatch[1].replace(/<[^>]+>/g, '').trim();
    if (!rawType) continue;

    const bin_type = inferBinType(rawType);
    const colour = inferColour(rawType);

    const tdRe = /<td[^>]*>([\s\S]*?)<\/td>/gi;
    let td: RegExpExecArray | null;
    while ((td = tdRe.exec(row[1])) !== null) {
      const dateText = td[1].replace(/<[^>]+>/g, '').trim();
      if (!dateText || dateText === '-' || /^n\/a$/i.test(dateText)) continue;

      let iso: string | null = null;
      if (/^today$/i.test(dateText)) iso = new Date().toISOString().slice(0, 10);
      else if (/^tomorrow$/i.test(dateText)) {
        const d = new Date();
        d.setDate(d.getDate() + 1);
        iso = d.toISOString().slice(0, 10);
      } else iso = parseDate(dateText);

      if (!iso) continue;
      out.push({ bin_type, date: iso, colour, frequency: 'fortnightly', notes: rawType });
    }
  }

  const seen = new Set<string>();
  return out.filter(c => {
    const key = `${c.date}:${c.bin_type}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

const collectionLookup = htmlScrapeAdapter({
  gss_code: LIVERPOOL_GSS_CODE,
  addressUrl: () => '',
  parseAddresses: () => [],
  collectionUrl: (address) =>
    `${BASE}/Bins/BinDatesTable?UPRN=${encodeURIComponent(address.uprn)}&HideGreenBin=False&ShowTable=True`,
  parseCollections: parseCollectionTable,
  baseHeaders: { 'Referer': REFERER },
  dedupe: false,
});

export const liverpoolAdapter: BinAdapter = {
  lookupAddresses: addressLookup.lookupAddresses,
  getCollections: collectionLookup.getCollections,
};
