/**
 * Aberdeenshire Council bin day adapter.
 * GSS: S12000034
 *
 * ASP.NET antiforgery flow on online.aberdeenshire.gov.uk:
 *   1. GET /Apps/Waste-Collections/ → __RequestVerificationToken + cookies.
 *   2. POST /Apps/Waste-Collections/ with token + PageModel.searchTerms
 *      → HTML with <a href="/Apps/Waste-Collections/Routes/Route/{uprn}">.
 *   3. GET /Apps/Waste-Collections/Routes/Route/{uprn}
 *      → HTML table: date / bin type / frequency per row.
 *
 * Migrated to sessionFlowAdapter; "session" is token + captured cookies.
 */

import type { BinAdapter } from './base';
import type { BinAddress, BinCollection } from '../types';
import { sessionFlowAdapter } from '../factories/session-flow';

const GSS_CODE = 'S12000034';
const BASE_URL = 'https://online.aberdeenshire.gov.uk';
const COLLECTIONS_PATH = '/Apps/Waste-Collections/';

interface AbsSession {
  token: string;
  cookies: string;
}

async function acquireSession(): Promise<AbsSession | null> {
  const res = await fetch(`${BASE_URL}${COLLECTIONS_PATH}`, {
    headers: { 'Accept': 'text/html', 'Accept-Language': 'en-GB,en;q=0.9' },
  }).catch(() => null);
  if (!res || !res.ok) return null;

  const html = await res.text().catch(() => '');
  const token =
    html.match(/name="__RequestVerificationToken"\s+type="hidden"\s+value="([^"]+)"/)?.[1] ??
    html.match(/__RequestVerificationToken[^>]+value="([^"]+)"/)?.[1];
  if (!token) return null;

  const setCookie = res.headers.get('set-cookie') ?? '';
  const cookies = setCookie
    .split(',').map(c => c.split(';')[0].trim()).filter(Boolean).join('; ');
  return { token, cookies };
}

const TYPE_PATTERNS: ReadonlyArray<readonly [RegExp, BinCollection['bin_type']]> = [
  [/food/i, 'food'],
  [/garden|green\s*waste/i, 'garden'],
  [/glass/i, 'glass'],
  [/clinical|medical|nappy/i, 'clinical'],
  [/recycl|blue\s*bin|paper|card|plastic|metal/i, 'recycling'],
  [/general|residual|grey|black/i, 'general'],
];

const COLOUR_PATTERNS: ReadonlyArray<readonly [RegExp, string]> = [
  [/food/i, 'green'],
  [/garden/i, 'green'],
  [/glass/i, 'green'],
  [/blue\s*bin/i, 'blue'],
  [/recycl/i, 'blue'],
  [/grey/i, 'grey'],
  [/general|residual|black/i, 'grey'],
  [/clinical/i, 'purple'],
];

function inferType(text: string): BinCollection['bin_type'] {
  for (const [re, t] of TYPE_PATTERNS) if (re.test(text)) return t;
  return 'other';
}
function inferColour(text: string): string {
  for (const [re, c] of COLOUR_PATTERNS) if (re.test(text)) return c;
  return 'unknown';
}

function parseFreq(text: string): BinCollection['frequency'] {
  const t = text.toLowerCase();
  if (/fortnightly|every 2 week|alternate/.test(t)) return 'fortnightly';
  if (/weekly|every week/.test(t)) return 'weekly';
  if (/monthly|4 week/.test(t)) return 'monthly';
  return 'unknown';
}

function parseDate(raw: string): string | null {
  const m = raw.match(/(\d{1,2})\/(\d{1,2})\/(\d{4})/);
  return m ? `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}` : null;
}

const sessionImpl = sessionFlowAdapter<AbsSession>({
  gss_code: GSS_CODE,
  acquireSession,

  addressUrl: () => `${BASE_URL}${COLLECTIONS_PATH}`,
  addressRequestInit: (postcode, session) => ({
    method: 'POST',
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded',
      'Accept': 'text/html',
      'Cookie': session.cookies,
      'Referer': `${BASE_URL}${COLLECTIONS_PATH}`,
    },
    body: new URLSearchParams({
      '__RequestVerificationToken': session.token,
      'PageModel.searchTerms': postcode,
      'SearchButton': 'Search',
    }).toString(),
  }),
  parseAddresses: (html, postcode): BinAddress[] => {
    const out: BinAddress[] = [];
    const linkRe = /href="\/Apps\/Waste-Collections\/Routes\/Route\/(\d+)"[^>]*>([^<]+)</gi;
    let m: RegExpExecArray | null;
    while ((m = linkRe.exec(html)) !== null) {
      const display = m[2].trim().replace(/\s+/g, ' ');
      if (m[1] && display) out.push({ uprn: m[1], display, postcode });
    }
    return out;
  },

  collectionUrl: (address) =>
    `${BASE_URL}${COLLECTIONS_PATH}Routes/Route/${encodeURIComponent(address.uprn)}`,
  parseCollections: (html): BinCollection[] => {
    const out: BinCollection[] = [];
    const rowRe = /<tr[^>]*>([\s\S]*?)<\/tr>/gi;
    let row: RegExpExecArray | null;
    while ((row = rowRe.exec(html)) !== null) {
      const cells = [...row[1].matchAll(/<td[^>]*>([\s\S]*?)<\/td>/gi)]
        .map(c => c[1].replace(/<[^>]+>/g, '').trim());
      if (cells.length < 2) continue;

      let dateStr: string | null = null;
      let binTypeText = '';
      let freqText = '';
      for (let i = 0; i < cells.length; i++) {
        const d = parseDate(cells[i]);
        if (d) {
          dateStr = d;
          binTypeText = cells[0] !== cells[i] ? cells[0] : (cells[1] !== cells[i] ? cells[1] : '');
          freqText = cells[cells.length - 1] !== cells[i] ? cells[cells.length - 1] : '';
          break;
        }
      }
      if (!dateStr) continue;

      const bin_type = inferType(binTypeText);
      const inferred = parseFreq(freqText);
      const frequency = inferred !== 'unknown'
        ? inferred
        : (bin_type === 'general' ? 'fortnightly' : 'weekly');

      out.push({
        bin_type,
        date: dateStr,
        colour: inferColour(binTypeText),
        frequency,
        notes: binTypeText || undefined,
      });
    }
    return out;
  },

  baseHeaders: { 'Accept-Language': 'en-GB,en;q=0.9', 'Referer': `${BASE_URL}${COLLECTIONS_PATH}` },
});

export const aberdeenshireAdapter: BinAdapter = sessionImpl;

export { GSS_CODE as ABERDEENSHIRE_GSS_CODE };
