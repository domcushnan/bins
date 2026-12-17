/**
 * Bristol City Council bin day adapter.
 * GSS: E06000023
 *
 * waste.bristol.gov.uk two-step form:
 *   POST /choose-an-address {postcode}
 *     → <select> options with value="UPRN000000272771"
 *   POST /your-collections {postcode, gazId} (session cookie required)
 *     → schedule HTML keyed by container span IDs
 *       (e.g. blackWheelieBin180LitresContainerName +
 *        blackWheelieBin180LitresNextCollectionDate)
 *
 * Hybrid: htmlScrapeAdapter for the single address POST;
 * sessionFlowAdapter for the collection lookup where acquireSession
 * re-POSTs the postcode to /choose-an-address to capture the cookie.
 */

import type { BinAdapter } from './base';
import type { BinAddress, BinCollection } from '../types';
import { htmlScrapeAdapter } from '../factories/html-scrape';
import { sessionFlowAdapter } from '../factories/session-flow';
import { dedupeCollections } from '../parsing';

const GSS_CODE = 'E06000023';
const BASE_URL = 'https://waste.bristol.gov.uk';

const BROWSER_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 ' +
  '(KHTML, like Gecko) Chrome/134.0.0.0 Safari/537.36';

const COMMON_HEADERS = {
  'User-Agent': BROWSER_UA,
  'Referer': `${BASE_URL}/`,
  'Accept-Language': 'en-GB,en;q=0.9',
};

interface BristolSession { cookies: string }

const BIN_TYPE_MAP: Array<[RegExp, BinCollection['bin_type']]> = [
  [/food/i, 'food'],
  [/garden/i, 'garden'],
  [/glass/i, 'glass'],
  [/clinical/i, 'clinical'],
  [/recycl/i, 'recycling'],
  [/rubbish|refuse|general|black/i, 'general'],
];

const COLOUR_MAP: Array<[RegExp, string]> = [
  [/food/i, 'green'],
  [/garden/i, 'green'],
  [/glass/i, 'clear'],
  [/recycl/i, 'blue'],
  [/rubbish|refuse|general|black/i, 'black'],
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
  january: 1, february: 2, march: 3, april: 4,
  may: 5, june: 6, july: 7, august: 8,
  september: 9, october: 10, november: 11, december: 12,
};

function parseDisplayDate(raw: string): string | null {
  const m = raw.match(/(\d{1,2})\s+([A-Za-z]+)\s+(\d{4})/);
  if (m) {
    const moNum = MONTHS[m[2].toLowerCase()];
    if (!moNum) return null;
    return `${m[3]}-${String(moNum).padStart(2, '0')}-${m[1].padStart(2, '0')}`;
  }
  const n = raw.match(/(\d{1,2})\s+([A-Za-z]+)/);
  if (n) {
    const moNum = MONTHS[n[2].toLowerCase()];
    if (!moNum) return null;
    const day = parseInt(n[1], 10);
    const today = new Date();
    let year = today.getFullYear();
    if (moNum < today.getMonth() + 1 ||
        (moNum === today.getMonth() + 1 && day < today.getDate())) {
      year += 1;
    }
    return `${year}-${String(moNum).padStart(2, '0')}-${n[1].padStart(2, '0')}`;
  }
  return null;
}

const addressImpl = htmlScrapeAdapter({
  gss_code: GSS_CODE,

  addressUrl: () => `${BASE_URL}/choose-an-address`,
  addressRequestInit: (postcode) => ({
    method: 'POST',
    headers: {
      ...COMMON_HEADERS,
      'Content-Type': 'application/x-www-form-urlencoded',
      'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
    },
    body: new URLSearchParams({ postcode }).toString(),
  }),
  parseAddresses: (html, postcode): BinAddress[] => {
    const out: BinAddress[] = [];
    const re = /<option\s+value=["']?(UPRN\d+)["']?[^>]*>([^<]+)<\/option>/gi;
    let m: RegExpExecArray | null;
    while ((m = re.exec(html)) !== null) {
      const uprn = m[1];
      const display = m[2].trim();
      if (uprn && display) out.push({ uprn, display, postcode });
    }
    return out;
  },

  collectionUrl: () => BASE_URL,
  parseCollections: () => [],

  dedupe: false,
});

const sessionImpl = sessionFlowAdapter<BristolSession>({
  gss_code: GSS_CODE,
  acquireSession: async (): Promise<BristolSession | null> => {
    // Posting an empty/dummy postcode is enough to spin up the cookie.
    const res = await fetch(`${BASE_URL}/choose-an-address`, {
      method: 'POST',
      headers: {
        ...COMMON_HEADERS,
        'Content-Type': 'application/x-www-form-urlencoded',
        'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
      },
      body: new URLSearchParams({ postcode: '' }).toString(),
    }).catch(() => null);
    if (!res) return null;
    return { cookies: (res.headers.get('set-cookie') ?? '').split(';')[0] ?? '' };
  },

  addressUrl: () => BASE_URL,
  parseAddresses: () => [],

  collectionUrl: () => `${BASE_URL}/your-collections`,
  collectionRequestInit: (address, session) => ({
    method: 'POST',
    headers: {
      ...COMMON_HEADERS,
      'Content-Type': 'application/x-www-form-urlencoded',
      'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
      ...(session.cookies ? { 'Cookie': session.cookies } : {}),
    },
    body: new URLSearchParams({
      postcode: address.postcode,
      gazId: address.uprn,
    }).toString(),
  }),
  parseCollections: (html): BinCollection[] => {
    const out: BinCollection[] = [];
    const nameRe = /id="([A-Za-z0-9]+)ContainerName"[^>]*>([\s\S]*?)<\/span>/gi;
    let m: RegExpExecArray | null;
    while ((m = nameRe.exec(html)) !== null) {
      const prefix = m[1];
      const label = m[2].replace(/<[^>]+>/g, '').trim();
      if (!label) continue;

      const dateRe = new RegExp(
        `id="${prefix}NextCollectionDate"[^>]*>([\\s\\S]*?)<\\/span>`,
        'i',
      );
      const dateMatch = html.match(dateRe);
      if (!dateMatch) continue;

      const iso = parseDisplayDate(dateMatch[1].replace(/<[^>]+>/g, '').trim());
      if (!iso) continue;

      const bin_type = inferBinType(label);
      out.push({
        bin_type,
        date: iso,
        colour: inferColour(label),
        frequency: bin_type === 'food' || bin_type === 'recycling' ? 'weekly' : 'fortnightly',
        notes: label,
      });
    }
    return dedupeCollections(out);
  },

  dedupe: false,
});

export const bristolAdapter: BinAdapter = {
  lookupAddresses: addressImpl.lookupAddresses,
  getCollections: sessionImpl.getCollections,
};

export { GSS_CODE as BRISTOL_GSS_CODE };
