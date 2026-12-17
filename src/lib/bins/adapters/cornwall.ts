/**
 * Cornwall Council bin day adapter.
 * GSS: E06000052
 *
 *   Address: Umbraco surface controller endpoint returns 404 — no public
 *            replacement. lookupAddresses returns []; caller supplies UPRN.
 *   Collection: GET /umbraco/surface/waste/MyCollectionDays?uprn={uprn}
 *               → HTML with .collection.text-center.service divs
 *                 containing <span>label</span> + <span>DAY</span>
 *                 + <span>DD Mon [YYYY]</span>.
 */

import type { BinAdapter } from './base';
import type { BinAddress, BinCollection } from '../types';
import { htmlScrapeAdapter } from '../factories/html-scrape';
import { dedupeCollections } from '../parsing';

const GSS_CODE = 'E06000052';
const COLLECTION_URL = 'https://www.cornwall.gov.uk/umbraco/surface/waste/MyCollectionDays';

const BROWSER_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 ' +
  '(KHTML, like Gecko) Chrome/134.0.0.0 Safari/537.36';

const BIN_TYPE_MAP: Array<[RegExp, BinCollection['bin_type']]> = [
  [/food/i, 'food'],
  [/garden|green.*waste/i, 'garden'],
  [/glass/i, 'glass'],
  [/clinical/i, 'clinical'],
  [/recycl/i, 'recycling'],
  [/rubbish|refuse|residual|general|black/i, 'general'],
];

const COLOUR_MAP: Array<[RegExp, string]> = [
  [/food/i, 'brown'],
  [/garden/i, 'green'],
  [/glass/i, 'clear'],
  [/recycl/i, 'blue'],
  [/rubbish|refuse|residual|general|black/i, 'black'],
];

function inferBinType(l: string): BinCollection['bin_type'] {
  for (const [re, type] of BIN_TYPE_MAP) if (re.test(l)) return type;
  return 'other';
}
function inferColour(l: string): string {
  for (const [re, c] of COLOUR_MAP) if (re.test(l)) return c;
  return 'unknown';
}

const MONTHS: Record<string, number> = {
  jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6,
  jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12,
  january: 1, february: 2, march: 3, april: 4, june: 6,
  july: 7, august: 8, september: 9, october: 10, november: 11, december: 12,
};

function parseCornwallDate(d: string, mo: string, yearStr?: string): string | null {
  const moNum = MONTHS[mo.toLowerCase()];
  if (!moNum) return null;
  let year: number;
  if (yearStr) {
    year = parseInt(yearStr, 10);
  } else {
    const today = new Date();
    year = today.getFullYear();
    const dayNum = parseInt(d, 10);
    if (moNum < today.getMonth() + 1 ||
        (moNum === today.getMonth() + 1 && dayNum < today.getDate())) {
      year += 1;
    }
  }
  return `${year}-${String(moNum).padStart(2, '0')}-${d.padStart(2, '0')}`;
}

const collectionImpl = htmlScrapeAdapter({
  gss_code: GSS_CODE,

  addressUrl: () => COLLECTION_URL,
  parseAddresses: () => [],

  collectionUrl: (address) =>
    `${COLLECTION_URL}?uprn=${encodeURIComponent(address.uprn)}`,
  collectionRequestInit: () => ({
    headers: {
      'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
      'User-Agent': BROWSER_UA,
      'Referer': 'https://www.cornwall.gov.uk/',
    },
  }),
  parseCollections: (html): BinCollection[] => {
    const out: BinCollection[] = [];
    const divRe = /<div[^>]*class="[^"]*collection[^"]*service[^"]*"[^>]*>([\s\S]*?)<\/div>/gi;
    let m: RegExpExecArray | null;
    while ((m = divRe.exec(html)) !== null) {
      const spans = [...m[1].matchAll(/<span[^>]*>([\s\S]*?)<\/span>/gi)].map(
        s => s[1].replace(/<[^>]+>/g, '').trim(),
      );
      if (spans.length < 2) continue;
      const label = spans[0];
      const dateParts = spans.slice(1).join(' ');
      const dm = dateParts.match(/(\d{1,2})\s+([A-Za-z]+)(?:\s+(\d{4}))?/);
      if (!dm) continue;

      const iso = parseCornwallDate(dm[1], dm[2], dm[3]);
      if (!iso) continue;

      const bin_type = inferBinType(label);
      out.push({
        bin_type,
        date: iso,
        colour: inferColour(label),
        frequency: bin_type === 'food' ? 'weekly' : 'fortnightly',
        notes: label,
      });
    }
    return dedupeCollections(out);
  },

  dedupe: false,
});

export const cornwallAdapter: BinAdapter = {
  async lookupAddresses(_postcode: string): Promise<BinAddress[]> {
    // Cornwall's address-lookup endpoint returns 404 and has no public
    // replacement; caller must supply a UPRN directly.
    return [];
  },
  getCollections: collectionImpl.getCollections,
};

export { GSS_CODE as CORNWALL_GSS_CODE };
