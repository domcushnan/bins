/**
 * Solihull Metropolitan Borough Council bin day adapter.
 * GSS: E08000029
 *
 * ASP.NET WebForms 3-step flow (same shape as Sunderland):
 *   1. acquireSession: GET → state1 + session cookie.
 *   2. Factory POSTs the postcode (step 2) → state2 + addresses list.
 *   3. For collections, parseCollections does the nested POST (step 3) with
 *      the UPRN selection, follows the 302 redirect to WebService.aspx, and
 *      parses the calendar page.
 */

import type { BinAdapter } from './base';
import type { BinAddress, BinCollection } from '../types';
import { sessionFlowAdapter } from '../factories/session-flow';
import { dedupeCollections } from '../parsing';

const GSS_CODE = 'E08000029';
const BASE_URL = 'https://digital.solihull.gov.uk';
const PORTAL_PATH = '/BinCollectionCalendar/';

interface SolihullSession {
  viewState: string;
  viewStateGenerator: string;
  eventValidation: string;
  cookie: string;
}

function extractAspState(html: string, setCookie: string): SolihullSession | null {
  const viewState = html.match(/id="__VIEWSTATE"\s+value="([^"]+)"/)?.[1];
  const viewStateGenerator = html.match(/id="__VIEWSTATEGENERATOR"\s+value="([^"]+)"/)?.[1] ?? '';
  const eventValidation = html.match(/id="__EVENTVALIDATION"\s+value="([^"]+)"/)?.[1] ?? '';
  if (!viewState) return null;
  return {
    viewState,
    viewStateGenerator,
    eventValidation,
    cookie: setCookie.split(';')[0] ?? '',
  };
}

async function acquireSession(): Promise<SolihullSession | null> {
  const res = await fetch(`${BASE_URL}${PORTAL_PATH}`, {
    headers: { 'Accept': 'text/html,application/xhtml+xml,*/*;q=0.9' },
  }).catch(() => null);
  if (!res || !res.ok) return null;
  return extractAspState(await res.text().catch(() => ''), res.headers.get('set-cookie') ?? '');
}

function postcodeBody(session: SolihullSession, postcode: string): string {
  return new URLSearchParams({
    __VIEWSTATE: session.viewState,
    __VIEWSTATEGENERATOR: session.viewStateGenerator,
    __EVENTVALIDATION: session.eventValidation,
    __LASTFOCUS: '',
    txtPostCode: postcode,
    butFindAddress: 'Find Address',
  }).toString();
}

function uprnBody(state: SolihullSession, postcode: string, uprn: string): string {
  return new URLSearchParams({
    __VIEWSTATE: state.viewState,
    __VIEWSTATEGENERATOR: state.viewStateGenerator,
    __EVENTVALIDATION: state.eventValidation,
    __LASTFOCUS: '',
    txtPostCode: postcode,
    lstAddresses: uprn,
    butProceed: 'Get your collection dates',
  }).toString();
}

const BIN_TYPE_PATTERNS: ReadonlyArray<readonly [RegExp, BinCollection['bin_type']]> = [
  [/recycl/i, 'recycling'],
  [/food/i, 'food'],
  [/garden|green\s*waste/i, 'garden'],
  [/glass/i, 'glass'],
  [/general|residual|refuse|black|grey|rubbish|domestic|household/i, 'general'],
];

function inferBinType(text: string): BinCollection['bin_type'] {
  for (const [re, t] of BIN_TYPE_PATTERNS) if (re.test(text)) return t;
  return 'other';
}

function inferColour(text: string): string {
  if (/black/i.test(text)) return 'black';
  if (/blue/i.test(text)) return 'blue';
  if (/brown/i.test(text)) return 'brown';
  if (/green/i.test(text)) return 'green';
  if (/grey/i.test(text)) return 'grey';
  if (/purple/i.test(text)) return 'purple';
  if (/recycl/i.test(text)) return 'blue';
  if (/general|refuse|rubbish|domestic/i.test(text)) return 'grey';
  if (/garden|green\s*waste|food/i.test(text)) return 'brown';
  return 'unknown';
}

const MONTHS: Record<string, string> = {
  january: '01', february: '02', march: '03', april: '04',
  may: '05', june: '06', july: '07', august: '08',
  september: '09', october: '10', november: '11', december: '12',
};

function parseDate(raw: string): string | null {
  const m = raw.match(/(\d{1,2})(?:st|nd|rd|th)?\s+([A-Za-z]+)\s+(\d{4})/i);
  if (m) {
    const moNum = MONTHS[m[2].toLowerCase()];
    if (moNum) return `${m[3]}-${moNum}-${m[1].padStart(2, '0')}`;
  }
  const s = raw.match(/(\d{1,2})\/(\d{1,2})\/(\d{4})/);
  if (s) return `${s[3]}-${s[2].padStart(2, '0')}-${s[1].padStart(2, '0')}`;
  return null;
}

export function parseCalendarPage(html: string): BinCollection[] {
  const out: BinCollection[] = [];
  // Service cards contain both the last visit and the next confirmed visit.
  for (const card of html.split(/<h4\b[^>]*>/i).slice(1)) {
    const label = card.split(/<\/h5>/i)[0].replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
    const text = card.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');
    const next = text.match(/your next collection will be on ([^.]+)/i);
    const date = next && parseDate(next[1]);
    if (!date || !label || label.length > 110) continue;
    out.push({ bin_type: inferBinType(label), date, colour: inferColour(label),
      frequency: /fortnightly/i.test(text) ? 'fortnightly' : 'unknown', notes: label });
  }
  return dedupeCollections(out);
}

const sessionImpl = sessionFlowAdapter<SolihullSession>({
  gss_code: GSS_CODE,
  acquireSession,

  addressUrl: () => `${BASE_URL}${PORTAL_PATH}`,
  addressRequestInit: (postcode, session) => ({
    method: 'POST',
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded',
      'Cookie': session.cookie,
      'Referer': `${BASE_URL}${PORTAL_PATH}`,
    },
    body: postcodeBody(session, postcode),
  }),
  parseAddresses: (html, postcode): BinAddress[] => {
    if (html.includes('Offline.aspx') || html.includes('temporarily unavailable')) return [];
    const selectMatch = html.match(/<select[^>]+name="lstAddresses"[^>]*>([\s\S]*?)<\/select>/i);
    if (!selectMatch) return [];

    const out: BinAddress[] = [];
    const re = /<option\s+value="([^"]+)"[^>]*>([\s\S]*?)<\/option>/gi;
    let m: RegExpExecArray | null;
    while ((m = re.exec(selectMatch[1])) !== null) {
      const uprn = m[1].trim();
      const display = m[2].replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim();
      if (uprn && uprn !== '0' && display) out.push({ uprn, display, postcode });
    }
    return out;
  },

  collectionUrl: () => `${BASE_URL}${PORTAL_PATH}`,
  collectionRequestInit: (address, session) => ({
    method: 'POST',
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded',
      'Cookie': session.cookie,
      'Referer': `${BASE_URL}${PORTAL_PATH}`,
    },
    body: postcodeBody(session, address.postcode),
  }),
  parseCollections: async (html1, address, session): Promise<BinCollection[]> => {
    if (html1.includes('temporarily unavailable')) return [];

    // Step 3: extract state2 from html1, then POST UPRN selection.
    const state2 = extractAspState(html1, '');
    if (!state2) return [];
    state2.cookie = state2.cookie || session.cookie;

    const res2 = await fetch(`${BASE_URL}${PORTAL_PATH}`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
        'Cookie': state2.cookie,
        'Referer': `${BASE_URL}${PORTAL_PATH}`,
      },
      body: uprnBody(state2, address.postcode, address.uprn),
      redirect: 'manual',
    }).catch(() => null);
    if (!res2) return [];

    // Follow the 302 redirect to WebService.aspx?UPRN=... manually.
    const location = res2.headers.get('location') ?? '';
    let html2: string;
    if (location) {
      const url = new URL(location, BASE_URL + PORTAL_PATH);
      if (url.origin !== BASE_URL) return [];
      const res2b = await fetch(url, {
        headers: { 'Cookie': state2.cookie, 'Referer': `${BASE_URL}${PORTAL_PATH}` },
      }).catch(() => null);
      if (!res2b || !res2b.ok) return [];
      html2 = await res2b.text().catch(() => '');
      if (html2.includes('Please wait whilst we retrieve') &&
          url.pathname === PORTAL_PATH + 'WebService.aspx' && url.searchParams.has('UPRN')) {
        // Normal browser navigation retains the exact council-supplied query.
        const calendar = new URL(url);
        calendar.pathname = PORTAL_PATH + 'Calendar.aspx';
        const final = await fetch(calendar, {
          headers: { Cookie: state2.cookie, Referer: url.href }, redirect: 'error',
          signal: AbortSignal.timeout(12000),
        });
        if (!final.ok) throw new Error('Solihull calendar unavailable');
        html2 = await final.text();
      }
    } else {
      html2 = await res2.text().catch(() => '');
    }

    if (html2.includes('temporarily unavailable') || html2.includes('Please wait whilst we retrieve')) {
      return [];
    }
    return parseCalendarPage(html2);
  },

  dedupe: false,
});

export const solihullAdapter: BinAdapter = sessionImpl;

export { GSS_CODE as SOLIHULL_GSS_CODE };
