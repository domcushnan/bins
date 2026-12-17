/**
 * Calderdale Metropolitan Borough Council bin day adapter.
 * GSS: E08000033
 *
 * JSP collection-day finder. Same base URL for every hop:
 *   GET — session cookie
 *   POST postcode — address dropdown <select id="uprn"> + hidden
 *     privacynoticeid input
 *   POST uprn + gdprTerms=Yes + privacynoticeid — schedule table
 *     <table id="collection">
 *
 * sessionFlowAdapter holds the GET-captured cookie; addressRequestInit
 * does the postcode POST, parseAddresses scrapes the select. For
 * getCollections, parseCollections re-POSTs postcode (we don't carry
 * the privacynoticeid through cleanly) and then POSTs uprn+gdpr.
 */

import type { BinAddress, BinCollection } from '../types';
import { sessionFlowAdapter } from '../factories/session-flow';
import { dedupeCollections } from '../parsing';

export const CALDERDALE_GSS_CODE = 'E08000033';

const BASE_URL = 'https://www.calderdale.gov.uk';
const FINDER_URL =
  `${BASE_URL}/environment/waste/household-collections/collectiondayfinder.jsp`;

const BROWSER_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 ' +
  '(KHTML, like Gecko) Chrome/134.0.0.0 Safari/537.36';

interface CalderdaleSession { cookies: string }

const BIN_TYPE_MAP: Array<[RegExp, BinCollection['bin_type']]> = [
  [/recycl.*food|food.*recycl/i, 'recycling'],
  [/recycl/i, 'recycling'],
  [/food/i, 'food'],
  [/garden|green\s*waste/i, 'garden'],
  [/glass/i, 'glass'],
  [/clinical|medical/i, 'clinical'],
  [/general|residual|refuse|black|grey|wheelie|rubbish|non.recycl/i, 'general'],
];

const COLOUR_MAP: Array<[RegExp, string]> = [
  [/black/i, 'black'],
  [/blue/i, 'blue'],
  [/green/i, 'green'],
  [/brown/i, 'brown'],
  [/purple/i, 'purple'],
  [/red/i, 'red'],
  [/yellow/i, 'yellow'],
  [/silver|grey|gray/i, 'grey'],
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
  january: '01', february: '02', march: '03', april: '04',
  may: '05', june: '06', july: '07', august: '08',
  september: '09', october: '10', november: '11', december: '12',
  jan: '01', feb: '02', mar: '03', apr: '04',
  jun: '06', jul: '07', aug: '08',
  sep: '09', oct: '10', nov: '11', dec: '12',
};

function parseUkDate(raw: string): string | null {
  const m = raw.match(/(\d{1,2})(?:st|nd|rd|th)?\s+([A-Za-z]+)\s+(\d{4})/i);
  if (m) {
    const moNum = MONTHS[m[2].toLowerCase()];
    if (moNum) return `${m[3]}-${moNum}-${m[1].padStart(2, '0')}`;
  }
  const s = raw.match(/(\d{1,2})\/(\d{1,2})\/(\d{4})/);
  return s ? `${s[3]}-${s[2].padStart(2, '0')}-${s[1].padStart(2, '0')}` : null;
}

function parseCollectionTable(html: string): BinCollection[] {
  const tableMatch = html.match(/id="collection"[^>]*>([\s\S]*?)<\/table>/i);
  if (!tableMatch) return [];

  const out: BinCollection[] = [];
  const rowRe = /<tr[^>]*>([\s\S]*?)<\/tr>/gi;
  let rm: RegExpExecArray | null;

  while ((rm = rowRe.exec(tableMatch[1])) !== null) {
    const tdRe = /<td[^>]*>([\s\S]*?)<\/td>/gi;
    const cells: string[] = [];
    let cm: RegExpExecArray | null;
    while ((cm = tdRe.exec(rm[1])) !== null) cells.push(cm[1]);
    if (cells.length < 3) continue;

    const rawType = cells[0].replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
    if (!rawType) continue;

    const bin_type = inferBinType(rawType);
    const colour = inferColour(rawType);
    const frequency: BinCollection['frequency'] =
      bin_type === 'recycling' || bin_type === 'food' ? 'weekly' : 'fortnightly';

    const strongRe = /<strong[^>]*>([\s\S]*?)<\/strong>/gi;
    let sm: RegExpExecArray | null;
    while ((sm = strongRe.exec(cells[2])) !== null) {
      const iso = parseUkDate(sm[1].replace(/<[^>]+>/g, '').trim());
      if (iso) out.push({ bin_type, date: iso, colour, frequency, notes: rawType });
    }
  }
  return dedupeCollections(out);
}

const COMMON_HEADERS = {
  'User-Agent': BROWSER_UA,
  'Accept': 'text/html,*/*',
  'Referer': FINDER_URL,
};

function extractCookies(res: Response): string {
  return (res.headers.get('set-cookie') ?? '').split(';')[0] ?? '';
}

export const calderdaleAdapter = sessionFlowAdapter<CalderdaleSession>({
  gss_code: CALDERDALE_GSS_CODE,
  acquireSession: async (): Promise<CalderdaleSession | null> => {
    const res = await fetch(FINDER_URL, {
      headers: { 'User-Agent': BROWSER_UA, 'Accept': 'text/html,*/*' },
    }).catch(() => null);
    if (!res) return null;
    return { cookies: extractCookies(res) };
  },

  addressUrl: () => FINDER_URL,
  addressRequestInit: (postcode, session) => ({
    method: 'POST',
    headers: {
      ...COMMON_HEADERS,
      'Content-Type': 'application/x-www-form-urlencoded',
      ...(session.cookies ? { 'Cookie': session.cookies } : {}),
    },
    body: new URLSearchParams({
      postcode,
      find: 'Find an address for this postcode',
    }).toString(),
  }),
  parseAddresses: (html, postcode): BinAddress[] => {
    const selectMatch = html.match(/id="uprn"[^>]*>([\s\S]*?)<\/select>/i);
    if (!selectMatch) return [];
    const out: BinAddress[] = [];
    const optRe = /<option\s+value="([^"]*)"[^>]*>([\s\S]*?)<\/option>/gi;
    let m: RegExpExecArray | null;
    while ((m = optRe.exec(selectMatch[1])) !== null) {
      const val = m[1].trim();
      const display = m[2].replace(/<[^>]+>/g, '').trim();
      if (
        val && val !== '0' && display &&
        display !== 'Select...' && display !== 'Please select'
      ) {
        out.push({ uprn: val, display, postcode });
      }
    }
    return out;
  },

  collectionUrl: () => FINDER_URL,
  collectionRequestInit: (address, session) => ({
    method: 'POST',
    headers: {
      ...COMMON_HEADERS,
      'Content-Type': 'application/x-www-form-urlencoded',
      ...(session.cookies ? { 'Cookie': session.cookies } : {}),
    },
    body: new URLSearchParams({
      postcode: address.postcode,
      find: 'Find an address for this postcode',
    }).toString(),
  }),
  parseCollections: async (html, address, session): Promise<BinCollection[]> => {
    // The page is the postcode-POST response. Extract privacynoticeid then
    // POST the uprn + gdpr consent.
    const pnidMatch = html.match(/name="privacynoticeid"\s+value="([^"]*)"/) ??
                      html.match(/value="([^"]*)"\s+name="privacynoticeid"/);
    const privacynoticeid = pnidMatch?.[1] ?? '323';

    const finalRes = await fetch(FINDER_URL, {
      method: 'POST',
      headers: {
        ...COMMON_HEADERS,
        'Content-Type': 'application/x-www-form-urlencoded',
        ...(session.cookies ? { 'Cookie': session.cookies } : {}),
      },
      body: new URLSearchParams({
        postcode: address.postcode,
        'email-address': '',
        uprn: address.uprn,
        gdprTerms: 'Yes',
        privacynoticeid,
        find: 'Show me my collection days',
      }).toString(),
    }).catch(() => null);
    if (!finalRes || !finalRes.ok) return [];

    const scheduleHtml = await finalRes.text().catch(() => '');
    return parseCollectionTable(scheduleHtml);
  },

  dedupe: false,
});
