/**
 * Derby City Council bin day adapter.
 * GSS: E06000015
 *
 * ASP.NET Core CookieTempData 5-step flow on secure.derby.gov.uk/binday:
 *   GET   /                 → antiforgery cookie + __RequestVerificationToken
 *   POST  /                 → 302 + .AspNetCore.Mvc.CookieTempDataProvider
 *                             (address list cached server-side)
 *   GET   /SelectProperty?postcode=… → HTML with <select name="SelectedUprn">
 *                             + fresh token
 *   POST  /SelectProperty?postcode=… (SelectedUprn + fresh token) → 302
 *                             + TempData with bin schedule
 *   GET   /BinDays/{uprn}?…  → schedule HTML
 *
 * Wired via sessionFlowAdapter: acquireSession does step 1; address-lookup
 * POSTs postcode (manual-redirect) and async parseAddresses follows the
 * 302 with TempData cookie to read the dropdown. Collection-lookup POSTs
 * postcode then async parseCollections chains the remaining three hops.
 */

import type { BinAddress, BinCollection } from '../types';
import { sessionFlowAdapter } from '../factories/session-flow';
import { dedupeCollections } from '../parsing';

export const GSS_CODE = 'E06000015';

const BASE_URL = 'https://secure.derby.gov.uk/binday';

const BROWSER_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 ' +
  '(KHTML, like Gecko) Chrome/134.0.0.0 Safari/537.36';

interface DerbySession { antiforgery: string; token: string }

const MONTHS: Record<string, string> = {
  january: '01', february: '02', march: '03', april: '04',
  may: '05', june: '06', july: '07', august: '08',
  september: '09', october: '10', november: '11', december: '12',
};

function parseDerbyDate(raw: string): string | null {
  const m = raw.match(/(\d{1,2})\s+(\w+)\s+(\d{4})/);
  if (!m) return null;
  const mo = MONTHS[m[2].toLowerCase()];
  return mo ? `${m[3]}-${mo}-${m[1].padStart(2, '0')}` : null;
}

const BIN_TYPE_MAP: Array<[RegExp, BinCollection['bin_type']]> = [
  [/food/i, 'food'],
  [/recycl/i, 'recycling'],
  [/garden|green\s+waste/i, 'garden'],
  [/glass/i, 'glass'],
  [/clinical|medical/i, 'clinical'],
  [/general|domestic|residual|rubbish|black|grey|gray/i, 'general'],
];

const COLOUR_MAP: Array<[RegExp, string]> = [
  [/black|general|domestic|residual/i, 'black'],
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

function extractCookie(res: Response): string {
  return (res.headers.get('set-cookie') ?? '').split(';')[0] ?? '';
}

function extractNamedCookie(res: Response, name: string): string {
  const raw = res.headers.get('set-cookie') ?? '';
  for (const part of raw.split('\n')) {
    const first = part.split(';')[0].trim();
    if (first.startsWith(name)) return first;
  }
  return '';
}

function extractToken(html: string): string {
  return html.match(
    /name="__RequestVerificationToken"\s+type="hidden"\s+value="([^"]+)"/,
  )?.[1] ?? '';
}

function parseAddressDropdown(html: string, postcode: string): BinAddress[] {
  const out: BinAddress[] = [];
  const re = /<option\s+value="(\d+)"[^>]*>([^<]+)<\/option>/gi;
  let m: RegExpExecArray | null;
  while ((m = re.exec(html)) !== null) {
    const uprn = m[1];
    const display = m[2].trim();
    if (uprn && uprn !== '0' && display) out.push({ uprn, display, postcode });
  }
  return out;
}

function parseBinDaysHtml(html: string): BinCollection[] {
  const text = html
    .replace(/<script[^>]*>[\s\S]*?<\/script>/gi, '')
    .replace(/<style[^>]*>[\s\S]*?<\/style>/gi, '');

  const collections: BinCollection[] = [];
  const today = new Date().toISOString().slice(0, 10);
  const cutoff = new Date();
  cutoff.setDate(cutoff.getDate() + 56);
  const cutoffStr = cutoff.toISOString().slice(0, 10);

  const blockRe = /class="binresult"([\s\S]*?)(?=class="binresult"|$)/gi;
  let block: RegExpExecArray | null;
  while ((block = blockRe.exec(text)) !== null) {
    const dateMatch = block[1].match(/<strong>([^<]+)<\/strong>/i);
    if (!dateMatch) continue;
    const iso = parseDerbyDate(dateMatch[1]);
    if (!iso || iso < today || iso > cutoffStr) continue;

    const imgMatch = block[1].match(/alt="([^"]+)"/i);
    if (!imgMatch) continue;
    const label = imgMatch[1];
    if (/no bins/i.test(label)) continue;

    collections.push({
      bin_type: inferBinType(label),
      date: iso,
      colour: inferColour(label),
      frequency: 'fortnightly',
    });
  }
  return dedupeCollections(collections);
}

function postcodeFormBody(postcode: string, token: string): string {
  return new URLSearchParams({
    Postcode: postcode,
    __RequestVerificationToken: token,
  }).toString();
}

function postHeaders(cookie: string): Record<string, string> {
  return {
    'Content-Type': 'application/x-www-form-urlencoded',
    'User-Agent': BROWSER_UA,
    'Referer': `${BASE_URL}/`,
    'Origin': 'https://secure.derby.gov.uk',
    'Accept': 'text/html,*/*',
    ...(cookie ? { 'Cookie': cookie } : {}),
  };
}

function absoluteUrl(loc: string): string {
  return loc.startsWith('http') ? loc : `https://secure.derby.gov.uk${loc}`;
}

export const derbyAdapter = sessionFlowAdapter<DerbySession>({
  gss_code: GSS_CODE,
  acquireSession: async (): Promise<DerbySession | null> => {
    const res = await fetch(`${BASE_URL}/`, {
      headers: { 'User-Agent': BROWSER_UA, 'Accept': 'text/html,*/*' },
    }).catch(() => null);
    if (!res || !res.ok) return null;

    const html = await res.text().catch(() => '');
    const token = extractToken(html);
    if (!token) return null;

    return { antiforgery: extractCookie(res), token };
  },

  addressUrl: () => `${BASE_URL}/`,
  addressRequestInit: (postcode, session) => ({
    method: 'POST',
    redirect: 'manual',
    headers: postHeaders(session.antiforgery),
    body: postcodeFormBody(postcode, session.token),
  }),
  parseAddresses: async (_text, postcode, session): Promise<BinAddress[]> => {
    // The POST response is a 302 with no useful body; we need to re-issue
    // the actual call to capture the TempData cookie and follow the Location.
    const postRes = await fetch(`${BASE_URL}/`, {
      method: 'POST',
      redirect: 'manual',
      headers: postHeaders(session.antiforgery),
      body: postcodeFormBody(postcode, session.token),
    }).catch(() => null);
    if (!postRes) return [];

    const tempdata = extractNamedCookie(postRes, '.AspNetCore.Mvc.CookieTempDataProvider');
    const location = postRes.headers.get('location') ?? '';
    if (!location) return [];

    const selectRes = await fetch(absoluteUrl(location), {
      headers: {
        'User-Agent': BROWSER_UA,
        'Accept': 'text/html,*/*',
        'Referer': `${BASE_URL}/`,
        'Cookie': [session.antiforgery, tempdata].filter(Boolean).join('; '),
      },
    }).catch(() => null);
    if (!selectRes || !selectRes.ok) return [];

    return parseAddressDropdown(await selectRes.text().catch(() => ''), postcode);
  },

  collectionUrl: () => `${BASE_URL}/`,
  collectionRequestInit: (address, session) => ({
    method: 'POST',
    redirect: 'manual',
    headers: postHeaders(session.antiforgery),
    body: postcodeFormBody(address.postcode, session.token),
  }),
  parseCollections: async (_text, address, session): Promise<BinCollection[]> => {
    // Re-issue the postcode POST to capture TempData + Location for the chain.
    const postRes = await fetch(`${BASE_URL}/`, {
      method: 'POST',
      redirect: 'manual',
      headers: postHeaders(session.antiforgery),
      body: postcodeFormBody(address.postcode, session.token),
    }).catch(() => null);
    if (!postRes) return [];

    const tempdata2 = extractNamedCookie(postRes, '.AspNetCore.Mvc.CookieTempDataProvider');
    const location2 = postRes.headers.get('location') ?? '';
    if (!location2) return [];
    const selectUrl = absoluteUrl(location2);

    const res3 = await fetch(selectUrl, {
      headers: {
        'User-Agent': BROWSER_UA,
        'Accept': 'text/html,*/*',
        'Referer': `${BASE_URL}/`,
        'Cookie': [session.antiforgery, tempdata2].filter(Boolean).join('; '),
      },
    }).catch(() => null);
    if (!res3 || !res3.ok) return [];

    const html3 = await res3.text().catch(() => '');
    const cookie3 = [
      session.antiforgery,
      extractCookie(res3) || tempdata2,
    ].filter(Boolean).join('; ');
    const token3 = extractToken(html3);
    if (!token3) return [];

    const pcNoSpace = address.postcode.trim().toUpperCase().replace(/\s+/g, '');
    const res4 = await fetch(`${BASE_URL}/SelectProperty?postcode=${pcNoSpace}`, {
      method: 'POST',
      redirect: 'manual',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
        'User-Agent': BROWSER_UA,
        'Referer': selectUrl,
        'Origin': 'https://secure.derby.gov.uk',
        'Accept': 'text/html,*/*',
        'Cookie': cookie3,
      },
      body: new URLSearchParams({
        SelectedUprn: address.uprn,
        __RequestVerificationToken: token3,
      }).toString(),
    }).catch(() => null);
    if (!res4) return [];

    const tempdata4 = extractNamedCookie(res4, '.AspNetCore.Mvc.CookieTempDataProvider');
    const location4 = res4.headers.get('location') ?? '';
    if (!location4) return [];

    const res5 = await fetch(absoluteUrl(location4), {
      headers: {
        'User-Agent': BROWSER_UA,
        'Accept': 'text/html,*/*',
        'Referer': selectUrl,
        'Cookie': [session.antiforgery, tempdata4].filter(Boolean).join('; '),
      },
    }).catch(() => null);
    if (!res5 || !res5.ok) return [];

    return parseBinDaysHtml(await res5.text().catch(() => ''));
  },

  dedupe: false,
});
