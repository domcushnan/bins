/**
 * North Somerset Council bin day adapter.
 * GSS: E06000024
 *
 * ASP.NET MVC form on forms.n-somerset.gov.uk/Waste with session-cookie
 * threading:
 *   1. POST /Waste/CollectionSchedule with postcode → <select id="SelectedUprn">
 *   2. POST /Waste/CollectionSchedule with postcode + SelectedUprn
 *      → 302 redirect + sets session cookie
 *   3. GET /Waste/CollectionSchedule/ViewSchedule with the session cookie
 *      → HTML table with Service / Next / Following dates
 *
 * The cookie-thread between steps 2 and 3 is what makes this awkward for
 * a flat factory call. htmlScrapeAdapter handles addresses (single POST),
 * and parseCollections does the full POST+capture+GET sequence as nested
 * fetches.
 */

import type { BinAddress, BinCollection } from '../types';
import { htmlScrapeAdapter } from '../factories/html-scrape';
import { dedupeCollections } from '../parsing';

const GSS_CODE = 'E06000024';
const FORM_BASE = 'https://forms.n-somerset.gov.uk/Waste';
const SCHEDULE_URL = `${FORM_BASE}/CollectionSchedule`;
const VIEW_URL = `${FORM_BASE}/CollectionSchedule/ViewSchedule`;

const SERVICE_TYPE_PATTERNS: ReadonlyArray<readonly [RegExp, BinCollection['bin_type']]> = [
  [/food/i, 'food'],
  [/garden/i, 'garden'],
  [/glass/i, 'glass'],
  [/clinical/i, 'clinical'],
  [/recycl/i, 'recycling'],
  [/rubbish|refuse|residual|general/i, 'general'],
];

const COLOUR_PATTERNS: ReadonlyArray<readonly [RegExp, string]> = [
  [/food/i, 'brown'],
  [/garden/i, 'green'],
  [/glass/i, 'clear'],
  [/recycl/i, 'blue'],
  [/rubbish|refuse|residual|general/i, 'black'],
];

function inferBinType(text: string): BinCollection['bin_type'] {
  for (const [re, t] of SERVICE_TYPE_PATTERNS) if (re.test(text)) return t;
  return 'other';
}
function inferColour(text: string): string {
  for (const [re, c] of COLOUR_PATTERNS) if (re.test(text)) return c;
  return 'unknown';
}

const MONTHS: Record<string, number> = {
  january: 1, february: 2, march: 3, april: 4,
  may: 5, june: 6, july: 7, august: 8,
  september: 9, october: 10, november: 11, december: 12,
};

function parseNsDate(raw: string): string | null {
  const m = raw.match(/(\d{1,2})\s+([A-Za-z]+)(?:\s+(\d{4}))?/);
  if (!m) return null;
  const moNum = MONTHS[m[2].toLowerCase()];
  if (!moNum) return null;
  let year: number;
  if (m[3]) year = parseInt(m[3], 10);
  else {
    const today = new Date();
    year = today.getFullYear();
    if (moNum < today.getMonth() + 1 ||
        (moNum === today.getMonth() + 1 && parseInt(m[1], 10) < today.getDate())) {
      year += 1;
    }
  }
  return `${year}-${String(moNum).padStart(2, '0')}-${m[1].padStart(2, '0')}`;
}

function extractCookieHeader(res: Response): string {
  const cookies =
    typeof (res.headers as { getSetCookie?: () => string[] }).getSetCookie === 'function'
      ? (res.headers as { getSetCookie: () => string[] }).getSetCookie()
      : [res.headers.get('set-cookie') ?? ''];
  return cookies
    .filter(Boolean)
    .join('; ')
    .split(';')
    .filter(p => p.includes('=') && !/(path|domain|expires|secure|httponly|samesite)/i.test(p.trim()))
    .map(p => p.trim())
    .join('; ');
}

function parseScheduleHtml(html: string): BinCollection[] {
  const out: BinCollection[] = [];
  const rowRe = /<tr[^>]*>([\s\S]*?)<\/tr>/gi;
  let m: RegExpExecArray | null;
  while ((m = rowRe.exec(html)) !== null) {
    const cells = [...m[1].matchAll(/<td[^>]*>([\s\S]*?)<\/td>/gi)]
      .map(c => c[1].replace(/<[^>]+>/g, '').trim());
    if (cells.length < 2) continue;
    const label = cells[0];
    if (!label || /service|type|collection/i.test(label)) continue;
    const dates = cells.slice(1).filter(c => /\d{1,2}\s+[A-Za-z]+/.test(c));
    if (dates.length === 0) continue;

    const bin_type = inferBinType(label);
    const colour = inferColour(label);
    const frequency: BinCollection['frequency'] =
      bin_type === 'food' || bin_type === 'recycling' ? 'weekly' : 'fortnightly';

    for (const dateStr of dates) {
      const iso = parseNsDate(dateStr);
      if (!iso) continue;
      out.push({ bin_type, date: iso, colour, frequency, notes: label });
    }
  }
  return dedupeCollections(out);
}

export const northSomersetAdapter = htmlScrapeAdapter({
  gss_code: GSS_CODE,

  addressUrl: () => SCHEDULE_URL,
  addressRequestInit: (postcode) => ({
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded', 'Referer': SCHEDULE_URL },
    body: new URLSearchParams({
      PreviousHouse: '',
      PreviousPostcode: '',
      Postcode: postcode,
      SelectedUprn: '',
    }).toString(),
    redirect: 'follow',
  }),
  parseAddresses: (html, postcode): BinAddress[] => {
    const out: BinAddress[] = [];
    const optRe = /<option\s+value="(\d+)"[^>]*>([\s\S]*?)<\/option>/gi;
    let m: RegExpExecArray | null;
    while ((m = optRe.exec(html)) !== null) {
      const display = m[2].replace(/<[^>]+>/g, '').trim();
      if (m[1] && display) out.push({ uprn: m[1], display, postcode });
    }
    return out;
  },

  // Dummy collection URL — parseCollections does the real 2-fetch sequence.
  collectionUrl: () => SCHEDULE_URL,
  collectionRequestInit: () => ({ method: 'GET' }),
  parseCollections: async (_html, address): Promise<BinCollection[]> => {
    // Step 1: POST with UPRN to establish the session cookie.
    const postRes = await fetch(SCHEDULE_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', 'Referer': SCHEDULE_URL },
      body: new URLSearchParams({
        PreviousHouse: '',
        PreviousPostcode: address.postcode,
        Postcode: address.postcode,
        SelectedUprn: address.uprn,
      }).toString(),
      redirect: 'manual',
    }).catch(() => null);
    if (!postRes) return [];

    const cookie = extractCookieHeader(postRes);

    // Step 2: GET the schedule view with the session cookie.
    const getRes = await fetch(VIEW_URL, {
      headers: {
        'Referer': SCHEDULE_URL,
        ...(cookie ? { 'Cookie': cookie } : {}),
      },
    }).catch(() => null);
    if (!getRes || !getRes.ok) return [];

    const html = await getRes.text().catch(() => '');
    return parseScheduleHtml(html);
  },

  dedupe: false,
});

export { GSS_CODE as NORTH_SOMERSET_GSS_CODE };
