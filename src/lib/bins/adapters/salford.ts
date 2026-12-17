/**
 * Salford City Council bin day adapter.
 * GSS: E08000006
 *
 * Hybrid pembrokeshire-pattern:
 *   - Address lookup: sessionFlowAdapter — captures the Umbraco antiforgery
 *     cookie on the search page, then POSTs /umbraco/api/SalfordAPI/AddressSearch
 *     with RequestVerificationToken header.
 *   - Collection lookup: plain GET of the iCal endpoint (no session needed).
 *     Reuses the _societyworks parseIcsCollections helper since the response
 *     is a standard VCALENDAR — Salford uses "DTSTART; VALUE = DATE:YYYYMMDD"
 *     (space before VALUE) which the shared parser already handles.
 */

import type { BinAdapter } from './base';
import type { BinAddress, BinCollection } from '../types';
import { sessionFlowAdapter } from '../factories/session-flow';
import { htmlScrapeAdapter } from '../factories/html-scrape';
import { dedupeCollections } from '../parsing';
import { parseIcsCollections } from './_societyworks';

const GSS_CODE = 'E08000006';
const SEARCH_URL = 'https://www.salford.gov.uk/bins-and-recycling/bin-collection-days/';
const ADDR_API = 'https://www.salford.gov.uk/umbraco/api/SalfordAPI/AddressSearch';
const ICAL_URL = 'https://www.salford.gov.uk/umbraco/api/salfordapi/GetBinCollectionsICS/';

interface SalfordSession { cookie: string; token: string }

async function acquireSession(): Promise<SalfordSession | null> {
  const res = await fetch(SEARCH_URL, { headers: { 'Accept': 'text/html' } }).catch(() => null);
  if (!res || !res.ok) return null;

  // Collect Set-Cookie headers (multiple) — the antiforgery cookie is required
  // alongside the form token (double-submit cookie pattern).
  const setCookies =
    typeof (res.headers as { getSetCookie?: () => string[] }).getSetCookie === 'function'
      ? (res.headers as { getSetCookie: () => string[] }).getSetCookie()
      : [res.headers.get('set-cookie') ?? ''].filter(Boolean);

  const antiforgery = setCookies
    .map(c => c.split(';')[0])
    .find(c => c.includes('Antiforgery') || c.includes('Forgery'));
  if (!antiforgery) return null;

  // The token sent in RequestVerificationToken is the value of the hidden
  // <input name="__RequestVerificationToken"> in the form, NOT the cookie
  // value. Earlier versions used the cookie value, which the server rejected
  // with HTTP 400.
  const html = await res.text().catch(() => '');
  const tokenMatch = html.match(
    /<input[^>]*name="__RequestVerificationToken"[^>]*value="([^"]+)"/i,
  );
  if (!tokenMatch) return null;

  return { cookie: antiforgery, token: tokenMatch[1] };
}

interface SalfordAddressResult {
  addresses?: Array<{ uprn: string; address: string }>;
}

const addressLookup = sessionFlowAdapter<SalfordSession>({
  gss_code: GSS_CODE,
  acquireSession,

  addressUrl: () => ADDR_API,
  addressRequestInit: (postcode, session) => ({
    method: 'POST',
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8',
      'X-Requested-With': 'XMLHttpRequest',
      'RequestVerificationToken': session.token,
      'Cookie': session.cookie,
      'Referer': SEARCH_URL,
    },
    body: `QueryStr=${encodeURIComponent(postcode)}`,
  }),
  parseAddresses: (text, postcode): BinAddress[] => {
    let data: SalfordAddressResult;
    try { data = JSON.parse(text) as SalfordAddressResult; } catch { return []; }
    if (!Array.isArray(data.addresses)) return [];
    return data.addresses
      .filter(a => a.uprn && a.address)
      .map(a => ({ uprn: a.uprn, display: a.address, postcode }));
  },

  // Unused — collectionLookup below owns getCollections.
  collectionUrl: () => ICAL_URL,
  parseCollections: () => [],
  dedupe: false,
});

const collectionLookup = htmlScrapeAdapter({
  gss_code: GSS_CODE,
  addressUrl: () => '',
  parseAddresses: () => [],
  collectionUrl: (address) => `${ICAL_URL}?UPRN=${encodeURIComponent(address.uprn)}`,
  parseCollections: (text): BinCollection[] => {
    if (!text.includes('BEGIN:VCALENDAR')) return [];
    return dedupeCollections(parseIcsCollections(text));
  },
  dedupe: false,
});

export const salfordAdapter: BinAdapter = {
  lookupAddresses: addressLookup.lookupAddresses,
  getCollections: collectionLookup.getCollections,
};

export { GSS_CODE as SALFORD_GSS_CODE };
