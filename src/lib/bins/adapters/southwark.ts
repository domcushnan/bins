/**
 * London Borough of Southwark bin day adapter.
 * GSS: E09000028
 *
 *   Address: GET /llpg/lookup?postcode={pc}&classification= → JSONP
 *            ([{Uprn, AddressLine1, ..., PostalCode}])
 *   Collection: GET /bins/lookup/{uprn} → HTML with
 *               "Next collection: Day, DD Mon YYYY" + frequency snippets.
 *
 * Both fetch-only; htmlScrapeAdapter fits.
 */

import type { BinAddress, BinCollection } from '../types';
import { htmlScrapeAdapter } from '../factories/html-scrape';
import { dedupeCollections } from '../parsing';

const GSS_CODE = 'E09000028';

const LLPG_URL = 'https://services.southwark.gov.uk/llpg/lookup';
const BINS_URL = 'https://services.southwark.gov.uk/bins/lookup';

interface LlpgAddress {
  Uprn: string | number;
  AddressLine1?: string;
  AddressLine2?: string;
  AddressLine3?: string;
  PostalCode?: string;
  Town?: string;
}

const BIN_TYPE_MAP: Array<[RegExp, BinCollection['bin_type']]> = [
  [/food/i, 'food'],
  [/recycl/i, 'recycling'],
  [/garden|green\s+waste/i, 'garden'],
  [/glass/i, 'glass'],
  [/clinical|medical/i, 'clinical'],
  [/rubbish|domestic|general|residual|black/i, 'general'],
];

const COLOUR_MAP: Array<[RegExp, string]> = [
  [/black|rubbish|domestic/i, 'black'],
  [/blue|recycl/i, 'blue'],
  [/green|garden/i, 'green'],
  [/brown|food/i, 'brown'],
  [/glass/i, 'clear'],
  [/grey|gray/i, 'grey'],
];

function inferBinType(t: string): BinCollection['bin_type'] {
  for (const [re, type] of BIN_TYPE_MAP) if (re.test(t)) return type;
  return 'other';
}
function inferColour(t: string): string {
  for (const [re, c] of COLOUR_MAP) if (re.test(t)) return c;
  return 'unknown';
}

const MONTHS: Record<string, string> = {
  January: '01', February: '02', March: '03', April: '04',
  May: '05', June: '06', July: '07', August: '08',
  September: '09', October: '10', November: '11', December: '12',
};

function parseLongDate(raw: string): string | null {
  const m = raw.match(/(\d{1,2})\s+([A-Za-z]+)\s+(\d{4})/);
  if (!m) return null;
  const mo = MONTHS[m[2]];
  return mo ? `${m[3]}-${mo}-${m[1].padStart(2, '0')}` : null;
}

export const southwarkAdapter = htmlScrapeAdapter({
  gss_code: GSS_CODE,

  addressUrl: (postcode) =>
    `${LLPG_URL}?postcode=${encodeURIComponent(postcode)}&classification=`,
  addressRequestInit: () => ({
    headers: { 'Accept': 'application/json, text/javascript, */*' },
  }),
  parseAddresses: (text, postcode): BinAddress[] => {
    const m = text.match(/^\s*\(\s*(\[[\s\S]*\])\s*\)\s*;?\s*$/);
    if (!m) return [];
    let rows: LlpgAddress[];
    try { rows = JSON.parse(m[1]) as LlpgAddress[]; } catch { return []; }
    if (!Array.isArray(rows) || rows.length === 0) return [];

    return rows.map(r => {
      const parts = [r.AddressLine1, r.AddressLine2, r.AddressLine3, r.Town]
        .filter(Boolean).join(', ');
      const display = parts ? `${parts}, ${r.PostalCode ?? postcode}` : postcode;
      return {
        uprn: String(r.Uprn),
        display: display.trim().replace(/,\s*,/g, ','),
        postcode: r.PostalCode ?? postcode,
      };
    });
  },

  collectionUrl: (address) => `${BINS_URL}/${address.uprn}`,
  collectionRequestInit: () => ({
    headers: { 'Accept': 'text/html,application/xhtml+xml,*/*' },
  }),
  parseCollections: (html): BinCollection[] => {
    const text = html
      .replace(/<script[^>]*>[\s\S]*?<\/script>/gi, ' ')
      .replace(/<style[^>]*>[\s\S]*?<\/style>/gi, ' ')
      .replace(/<[^>]+>/g, ' ')
      .replace(/&amp;/g, '&')
      .replace(/&nbsp;/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();

    const out: BinCollection[] = [];
    const dateRe = /Next\s+collection[:\s]+(?:\w+,?\s+)?(\d{1,2}\s+[A-Za-z]+\s+\d{4})/gi;
    let m: RegExpExecArray | null;
    while ((m = dateRe.exec(text)) !== null) {
      const iso = parseLongDate(m[1]);
      if (!iso) continue;
      const ctx = text.slice(Math.max(0, m.index - 400), m.index + m[0].length + 100);

      let frequency: BinCollection['frequency'] = 'unknown';
      if (/every\s+week|weekly/i.test(ctx)) frequency = 'weekly';
      else if (/fortnightly|alternate|every\s+other/i.test(ctx)) frequency = 'fortnightly';
      else if (/monthly|4\s+week/i.test(ctx)) frequency = 'monthly';

      out.push({
        bin_type: inferBinType(ctx),
        date: iso,
        colour: inferColour(ctx),
        frequency,
      });
    }
    return dedupeCollections(out);
  },

  dedupe: false,
});

export { GSS_CODE as SOUTHWARK_GSS_CODE };
