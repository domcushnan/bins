/**
 * Newcastle upon Tyne City Council bin day adapter.
 * GSS: E08000021
 *
 *   Address: POST /my-neighbourhood/ with postcode + (empty) house_number,
 *            scrape the <select> options for UPRN values. Falls back to a
 *            UPRN-finder placeholder if the portal returns no options.
 *   Collection: GET /my-neighbourhood/ajax/getBinsNew.php?uprn={uprn12}
 *               (UPRN zero-padded to 12 chars). Returns HTML with
 *               "[Green|Blue|Brown] Bin (category)" + "Next collection : DD-Mon-YYYY".
 */

import type { BinAdapter } from './base';
import type { BinAddress, BinCollection } from '../types';
import { htmlScrapeAdapter } from '../factories/html-scrape';
import { dedupeCollections } from '../parsing';

export const NEWCASTLE_GSS_CODE = 'E08000021';

const BINS_API = 'https://community.newcastle.gov.uk/my-neighbourhood/ajax/getBinsNew.php';
const MY_NEIGHBOURHOOD = 'https://community.newcastle.gov.uk/my-neighbourhood/';

const BROWSER_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 ' +
  '(KHTML, like Gecko) Chrome/134.0.0.0 Safari/537.36';

const BIN_TYPE_MAP: Array<[RegExp, BinCollection['bin_type']]> = [
  [/recycl|blue/i, 'recycling'],
  [/garden|brown/i, 'garden'],
  [/food/i, 'food'],
  [/glass/i, 'glass'],
  [/clinical|medical/i, 'clinical'],
  [/domestic|general|refuse|rubbish|residual|green\s+bin|green\s+.*domestic/i, 'general'],
];

function inferBinType(t: string): BinCollection['bin_type'] {
  for (const [re, type] of BIN_TYPE_MAP) if (re.test(t)) return type;
  return 'other';
}

const MONTHS: Record<string, string> = {
  jan: '01', feb: '02', mar: '03', apr: '04', may: '05', jun: '06',
  jul: '07', aug: '08', sep: '09', oct: '10', nov: '11', dec: '12',
};

function parseBinDate(raw: string): string | null {
  const m = raw.match(/(\d{1,2})[- ]([A-Za-z]{3,})[- ](\d{4})/i);
  if (m) {
    const moNum = MONTHS[m[2].toLowerCase().slice(0, 3)];
    if (moNum) return `${m[3]}-${moNum}-${m[1].padStart(2, '0')}`;
  }
  const slash = raw.match(/(\d{1,2})\/(\d{1,2})\/(\d{4})/);
  if (slash) return `${slash[3]}-${slash[2].padStart(2, '0')}-${slash[1].padStart(2, '0')}`;
  return null;
}

function padUprn(uprn: string): string {
  return uprn.replace(/\D/g, '').padStart(12, '0');
}

const collectionImpl = htmlScrapeAdapter({
  gss_code: NEWCASTLE_GSS_CODE,

  addressUrl: () => MY_NEIGHBOURHOOD,
  parseAddresses: () => [],

  collectionUrl: (address) => `${BINS_API}?uprn=${padUprn(address.uprn)}`,
  collectionRequestInit: () => ({
    headers: {
      'User-Agent': BROWSER_UA,
      'Accept': 'text/html,application/xhtml+xml',
      'Referer': MY_NEIGHBOURHOOD,
    },
  }),
  parseCollections: (html): BinCollection[] => {
    const out: BinCollection[] = [];
    const re =
      /(Green|Blue|Brown)\s+[Bb]in\s*\(([^)]+)\)[\s\S]{0,400}?Next\s+collection\s*[:\-]\s*([\w-]+)/gi;
    let m: RegExpExecArray | null;
    while ((m = re.exec(html)) !== null) {
      const colour = m[1].toLowerCase();
      const category = m[2].trim();
      const dateStr = m[3].trim();
      if (!dateStr || /n\/a|no\s*result/i.test(dateStr)) continue;

      const iso = parseBinDate(dateStr);
      if (!iso) continue;

      const label = `${m[1]} Bin (${category})`;
      out.push({
        bin_type: inferBinType(label),
        date: iso,
        colour,
        frequency: 'fortnightly',
        notes: label,
      });
    }
    return dedupeCollections(out);
  },

  dedupe: false,
});

async function tryPortalAddresses(postcode: string): Promise<BinAddress[]> {
  const res = await fetch(MY_NEIGHBOURHOOD, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded',
      'User-Agent': BROWSER_UA,
      'Accept': 'text/html',
      'Origin': 'https://community.newcastle.gov.uk',
      'Referer': MY_NEIGHBOURHOOD,
    },
    body: new URLSearchParams({ postcode, house_number: '' }).toString(),
  }).catch(() => null);
  if (!res || !res.ok) return [];

  const html = await res.text().catch(() => '');
  const sel = html.match(/<select[^>]+>([\s\S]*?)<\/select>/i);
  if (!sel) return [];

  const out: BinAddress[] = [];
  const optRe = /<option[^>]+value="([^"]+)"[^>]*>([\s\S]*?)<\/option>/gi;
  let m: RegExpExecArray | null;
  while ((m = optRe.exec(sel[1])) !== null) {
    const value = m[1].trim();
    const display = m[2].replace(/<[^>]+>/g, '').trim();
    if (!value || /please select/i.test(display)) continue;
    out.push({ uprn: value, display, postcode });
  }
  return out;
}

export const newcastleAdapter: BinAdapter = {
  async lookupAddresses(postcode: string): Promise<BinAddress[]> {
    const pc = postcode.trim().toUpperCase().replace(/\s+/, ' ');
    const portal = await tryPortalAddresses(pc);
    if (portal.length > 0) return portal;
    return [{
      uprn: '',
      display: `${pc} — enter your UPRN (find at https://uprn.uk)`,
      postcode: pc,
    }];
  },
  getCollections: collectionImpl.getCollections,
};
