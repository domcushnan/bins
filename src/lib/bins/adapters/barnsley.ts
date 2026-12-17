/**
 * Barnsley Metropolitan Borough Council bin day adapter.
 * GSS: E08000038
 *
 * waste.barnsley.gov.uk ASP.NET MVC 5-step flow:
 *   GET  /BeforeYouBegin → 302 → GET /SelectAddress  (cookies + token)
 *   POST /SelectAddress (postcode + token) → 302       (server-side address state)
 *   GET  /SelectAddress                                (fresh token + dropdown)
 *   POST /SelectAddress (uprn + fresh token) → 302   /Collections
 *   GET  /Collections                                 schedule HTML
 *
 * sessionFlowAdapter handles the bootstrap; async parseAddresses chains
 * postcode-POST → fresh-GET → parse. async parseCollections chains
 * postcode-POST → fresh-GET → uprn-POST → collections-GET → parse.
 */

import type { BinAddress, BinCollection } from '../types';
import { sessionFlowAdapter } from '../factories/session-flow';

export const GSS_CODE = 'E08000038';

const BASE_URL   = 'https://waste.barnsley.gov.uk';
const BEFORE_URL = `${BASE_URL}/ViewCollection/BeforeYouBegin`;
const SELECT_URL = `${BASE_URL}/ViewCollection/SelectAddress`;
// /ViewCollection/Collections is the documented final endpoint, but we follow
// the Location header from the UPRN POST in practice (the server sometimes
// appends a query string).

const BROWSER_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 ' +
  '(KHTML, like Gecko) Chrome/134.0.0.0 Safari/537.36';

const COMMON_HEADERS = {
  'User-Agent': BROWSER_UA,
  'Accept-Language': 'en-GB,en;q=0.9',
};

interface BarnsleySession { cookie: string; token: string }

// The schedule labels bins by colour only ("Grey", "Blue", "Brown", "Green"):
// grey = general waste, blue = paper/card, brown = glass/cans/plastics,
// green = garden waste (subscription).
const BIN_TYPE_MAP: Array<[RegExp, BinCollection['bin_type']]> = [
  [/food/i, 'food'],
  [/garden|green/i, 'garden'],
  [/glass/i, 'glass'],
  [/clinical|medical/i, 'clinical'],
  [/recycl|paper|card|plastic|metal|blue|brown/i, 'recycling'],
  [/general|refuse|black|grey|residual|household|rubbish|wheelie/i, 'general'],
];

const COLOUR_MAP: Array<[RegExp, string]> = [
  [/black/i, 'black'],
  [/blue/i, 'blue'],
  [/brown/i, 'brown'],
  [/green/i, 'green'],
  [/grey|gray|silver/i, 'grey'],
  [/purple/i, 'purple'],
  [/red/i, 'red'],
];

function inferBinType(label: string): BinCollection['bin_type'] {
  for (const [re, t] of BIN_TYPE_MAP) if (re.test(label)) return t;
  return 'other';
}

function inferColour(label: string, bin_type: BinCollection['bin_type']): string {
  for (const [re, c] of COLOUR_MAP) if (re.test(label)) return c;
  switch (bin_type) {
    case 'general':   return 'black';
    case 'recycling': return 'grey';
    case 'garden':    return 'brown';
    case 'food':      return 'green';
    default:          return 'unknown';
  }
}

const MONTHS: Record<string, string> = {
  january:'01', february:'02', march:'03', april:'04', may:'05', june:'06',
  july:'07', august:'08', september:'09', october:'10', november:'11', december:'12',
  jan:'01', feb:'02', mar:'03', apr:'04', jun:'06', jul:'07', aug:'08',
  sep:'09', oct:'10', nov:'11', dec:'12',
};

function parseDate(raw: string): string | null {
  const m1 = raw.match(/([A-Za-z]+)\s+(\d{1,2}),?\s+(\d{4})/);
  if (m1) {
    const mo = MONTHS[m1[1].toLowerCase()];
    if (mo) return `${m1[3]}-${mo}-${m1[2].padStart(2, '0')}`;
  }
  const m2 = raw.match(/(\d{1,2})\s+([A-Za-z]+)\s+(\d{4})/);
  if (m2) {
    const mo = MONTHS[m2[2].toLowerCase()];
    if (mo) return `${m2[3]}-${mo}-${m2[1].padStart(2, '0')}`;
  }
  const m3 = raw.match(/(\d{1,2})\/(\d{1,2})\/(\d{4})/);
  if (m3) return `${m3[3]}-${m3[2].padStart(2, '0')}-${m3[1].padStart(2, '0')}`;
  return null;
}

/**
 * Merge Set-Cookie headers into a cookie string. The site spreads its session
 * across responses (.AspNetCore.Session on the first redirect, the antiforgery
 * cookie on the form GET), so each step must add to the jar, not replace it.
 */
export function mergeCookies(existing: string, res: Response): string {
  const jar = new Map<string, string>();
  for (const part of existing.split(';')) {
    const p = part.trim();
    const eq = p.indexOf('=');
    if (eq > 0) jar.set(p.slice(0, eq), p.slice(eq + 1));
  }
  const setCookies = typeof res.headers.getSetCookie === 'function'
    ? res.headers.getSetCookie()
    : [];
  for (const sc of setCookies) {
    const first = sc.split(';')[0].trim();
    const eq = first.indexOf('=');
    if (eq > 0) jar.set(first.slice(0, eq), first.slice(eq + 1));
  }
  return [...jar].map(([k, v]) => `${k}=${v}`).join('; ');
}

function extractToken(html: string): string {
  return html.match(/name="__RequestVerificationToken"[^>]+value="([^"]+)"/)?.[1] ?? '';
}

export function parseAddressHtml(html: string, pc: string): BinAddress[] {
  const out: BinAddress[] = [];
  const optRe = /<option[^>]+value="(\d{6,})"[^>]*>([^<]+)<\/option>/gi;
  let m: RegExpExecArray | null;
  while ((m = optRe.exec(html)) !== null) {
    const uprn = m[1];
    const display = m[2].trim();
    if (uprn && display) out.push({ uprn, display, postcode: pc });
  }
  return out;
}

export function parseCollectionHtml(html: string): BinCollection[] {
  const collections: BinCollection[] = [];
  const usedBins = new Set<string>();

  const addCollection = (rawDate: string, binTypes: string[]) => {
    const iso = parseDate(rawDate);
    if (!iso) return;
    for (const label of binTypes) {
      const trimmed = label.trim();
      if (!trimmed) continue;
      const key = `${iso}:${trimmed}`;
      if (usedBins.has(key)) continue;
      usedBins.add(key);
      const bin_type = inferBinType(trimmed);
      collections.push({
        bin_type,
        date: iso,
        colour: inferColour(trimmed, bin_type),
        frequency: 'fortnightly',
        notes: trimmed,
      });
    }
  };

  const firstFieldset = html.match(/<fieldset[^>]*>([\s\S]*?)<\/fieldset>/i);
  if (firstFieldset) {
    const inner = firstFieldset[1];
    const dateM = inner.match(/<em[^>]*class="[^"]*ui-bin-next-date[^"]*"[^>]*>([\s\S]*?)<\/em>/i);
    const typeM = inner.match(/<p[^>]*class="[^"]*ui-bin-next-type[^"]*"[^>]*>([\s\S]*?)<\/p>/i);
    if (dateM && typeM) {
      const rawDate = dateM[1].replace(/<[^>]+>/g, '').trim();
      const binTypes = typeM[1].replace(/<[^>]+>/g, '').split(',');
      addCollection(rawDate, binTypes);
    }
  }

  const fieldsets = [...html.matchAll(/<fieldset[^>]*>([\s\S]*?)<\/fieldset>/gi)];
  const tableFieldset = fieldsets[1]?.[1] ?? '';
  const rowRe = /<tr[^>]*>([\s\S]*?)<\/tr>/gi;
  let rm: RegExpExecArray | null;
  while ((rm = rowRe.exec(tableFieldset)) !== null) {
    const cells: string[] = [];
    const tdRe = /<td[^>]*>([\s\S]*?)<\/td>/gi;
    let tm: RegExpExecArray | null;
    while ((tm = tdRe.exec(rm[1])) !== null) {
      cells.push(tm[1].replace(/<[^>]+>/g, '').trim());
    }
    if (cells.length < 2) continue;
    addCollection(cells[0], cells[1].split(','));
  }

  return collections;
}

async function startSession(): Promise<BarnsleySession | null> {
  const res = await fetch(BEFORE_URL, {
    redirect: 'manual',
    headers: { ...COMMON_HEADERS, 'Accept': 'text/html,*/*' },
  }).catch(() => null);
  if (!res) return null;

  const cookie1 = mergeCookies('', res);
  const location = res.headers.get('location') ?? SELECT_URL;
  const targetUrl = location.startsWith('http') ? location : `${BASE_URL}${location}`;

  const res2 = await fetch(targetUrl, {
    headers: {
      ...COMMON_HEADERS,
      'Accept': 'text/html,*/*',
      ...(cookie1 ? { 'Cookie': cookie1 } : {}),
    },
  }).catch(() => null);
  if (!res2 || !res2.ok) return null;

  const html = await res2.text().catch(() => '');
  return {
    cookie: mergeCookies(cookie1, res2),
    token: extractToken(html),
  };
}

function postcodeBody(postcode: string, token: string): string {
  return new URLSearchParams({
    'personInfo.person1.HouseNumberOrName': '',
    'personInfo.person1.Postcode': postcode,
    'person1_FindAddress': 'Find address',
    '__RequestVerificationToken': token,
  }).toString();
}

function postHeaders(cookie: string): Record<string, string> {
  return {
    ...COMMON_HEADERS,
    'Content-Type': 'application/x-www-form-urlencoded',
    'Accept': 'text/html,*/*',
    'Referer': SELECT_URL,
    'Cookie': cookie,
  };
}

export const barnsleyAdapter = sessionFlowAdapter<BarnsleySession>({
  gss_code: GSS_CODE,
  acquireSession: startSession,

  addressUrl: () => SELECT_URL,
  addressRequestInit: (postcode, session) => ({
    method: 'POST',
    redirect: 'manual',
    headers: postHeaders(session.cookie),
    body: postcodeBody(postcode, session.token),
  }),
  parseAddresses: async (_text, postcode, session): Promise<BinAddress[]> => {
    // The POST returned 302 + updated session state; refetch /SelectAddress
    // to read the address dropdown.
    const res = await fetch(SELECT_URL, {
      headers: {
        ...COMMON_HEADERS,
        'Accept': 'text/html,*/*',
        'Referer': SELECT_URL,
        'Cookie': session.cookie,
      },
    }).catch(() => null);
    if (!res || !res.ok) return [];
    return parseAddressHtml(await res.text().catch(() => ''), postcode);
  },

  collectionUrl: () => SELECT_URL,
  collectionRequestInit: (address, session) => ({
    method: 'POST',
    redirect: 'manual',
    headers: postHeaders(session.cookie),
    body: postcodeBody(address.postcode, session.token),
  }),
  parseCollections: async (_text, address, session): Promise<BinCollection[]> => {
    // Postcode POST updated server-side state; GET to read fresh token + dropdown.
    const res3 = await fetch(SELECT_URL, {
      headers: {
        ...COMMON_HEADERS,
        'Accept': 'text/html,*/*',
        'Referer': SELECT_URL,
        'Cookie': session.cookie,
      },
    }).catch(() => null);
    if (!res3 || !res3.ok) return [];

    const html3 = await res3.text().catch(() => '');
    const token3 = extractToken(html3);
    const cookie3 = mergeCookies(session.cookie, res3);

    // POST UPRN selection → 302 to /Collections.
    const res4 = await fetch(SELECT_URL, {
      method: 'POST',
      redirect: 'manual',
      headers: postHeaders(cookie3),
      body: new URLSearchParams({
        'personInfo.person1.HouseNumberOrName': '',
        'personInfo.person1.Postcode': address.postcode,
        'personInfo.person1.UPRN': address.uprn,
        'person1_SelectAddress': 'Select address',
        '__RequestVerificationToken': token3,
      }).toString(),
    }).catch(() => null);
    if (!res4) return [];

    const cookie4 = mergeCookies(cookie3, res4);
    const collectionsLocation = res4.headers.get('location') ?? '/ViewCollection/Collections';
    const collectionsUrl = collectionsLocation.startsWith('http')
      ? collectionsLocation
      : `${BASE_URL}${collectionsLocation}`;

    const res5 = await fetch(collectionsUrl, {
      headers: {
        ...COMMON_HEADERS,
        'Accept': 'text/html,*/*',
        'Referer': SELECT_URL,
        'Cookie': cookie4,
      },
    }).catch(() => null);
    if (!res5 || !res5.ok) return [];

    return parseCollectionHtml(await res5.text().catch(() => ''));
  },

  dedupe: false,
});

export { GSS_CODE as BARNSLEY_GSS_CODE };
