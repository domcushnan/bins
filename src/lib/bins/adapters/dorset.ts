/**
 * Dorset Council bin day adapter.
 * GSS: E06000059
 *
 * The council's "My local information" page (dorsetcouncil.gov.uk) is a
 * Liferay site. Its address picker and its bins tab use two services:
 *
 *   1. Address search: the picker calls Liferay's JSON web service
 *        POST /api/jsonws/placecube_digitalplace.addresscontext/search-address-by-postcode
 *        form: companyId, postcode, fallbackToNationalLookup=false, p_auth
 *      `companyId` and the `p_auth` token come from the page itself, and the
 *      call carries the page's session cookies, so we load the page first.
 *        → [{ UPRN, fullAddress, addressLine1..4, city, postcode, current }]
 *   2. Bin days: the bins tab reads the council's open geo API per service
 *        GET https://geoapi.dorsetcouncil.gov.uk/v1/services/{service}/{uprn}
 *      for refuseday, recyclingday, foodwasteday and gardenwasteday
 *        → { values: [{ dateNextVisit: 'YYYY-MM-DD', frequency, type, dayOfWeek }] }
 *      Garden waste only has values for subscribed properties.
 *
 * The geo API gives the next visit per stream, so each bin yields one date.
 */

import type { BinAdapter } from './base';
import type { BinAddress, BinCollection } from '../types';
import { BROWSER_UA, dedupeCollections, inferFrequency, normalisePostcode } from '../parsing';

const GSS_CODE = 'E06000059';
const SITE = 'https://www.dorsetcouncil.gov.uk';
const PAGE_URL = `${SITE}/my-local-information`;
const ADDRESS_URL = `${SITE}/api/jsonws/placecube_digitalplace.addresscontext/search-address-by-postcode`;
const GEO_API = 'https://geoapi.dorsetcouncil.gov.uk/v1/services';
const TIMEOUT_MS = 20_000;

interface DorsetStream {
  service: string;
  bin_type: BinCollection['bin_type'];
  colour: string;
  label: string;
}

/** Colours from the council's own bin pages. */
const STREAMS: readonly DorsetStream[] = [
  { service: 'refuseday', bin_type: 'general', colour: 'black', label: 'Rubbish' },
  { service: 'recyclingday', bin_type: 'recycling', colour: 'green', label: 'Recycling' },
  { service: 'foodwasteday', bin_type: 'food', colour: 'brown', label: 'Food waste' },
  { service: 'gardenwasteday', bin_type: 'garden', colour: 'brown', label: 'Garden waste' },
];

export interface DorsetAddressRow {
  UPRN?: string | number;
  fullAddress?: string;
  addressLine1?: string;
  addressLine2?: string;
  addressLine3?: string;
  addressLine4?: string;
  city?: string;
  postcode?: string;
  current?: boolean;
}

export interface DorsetServiceValue {
  dateNextVisit?: string | null;
  frequency?: string | null;
  type?: string | null;
  dayOfWeek?: string | null;
}

export interface DorsetServiceResponse {
  serviceCode?: string;
  values?: DorsetServiceValue[] | null;
}

export interface DorsetPageContext {
  companyId: string;
  authToken: string;
  cookies: string;
}

/** Pull the Liferay company id and CSRF token from the page. */
export function parsePageContext(html: string, cookies: string): DorsetPageContext {
  const company = /getCompanyId:\s*function\s*\(\)\s*\{\s*return\s*'?(\d+)'?/.exec(html);
  const token = /authToken\s*=\s*'([^']+)'/.exec(html);
  if (!company || !token) throw new Error('Dorset: page is missing its session details');
  return { companyId: company[1], authToken: token[1], cookies };
}

function cookieHeader(res: Response): string {
  const list = typeof res.headers.getSetCookie === 'function' ? res.headers.getSetCookie() : [];
  return list.map(c => c.split(';')[0].trim()).filter(Boolean).join('; ');
}

export function rowsToAddresses(rows: DorsetAddressRow[], postcode: string): BinAddress[] {
  const out: BinAddress[] = [];
  const seen = new Set<string>();
  for (const r of rows) {
    if (r.current === false) continue;
    const uprn = r.UPRN === undefined || r.UPRN === null ? '' : String(r.UPRN).trim();
    if (!/^\d+$/.test(uprn) || seen.has(uprn)) continue;
    seen.add(uprn);
    const display =
      (r.fullAddress ?? '').replace(/\s+/g, ' ').trim() ||
      [r.addressLine1, r.addressLine2, r.addressLine3, r.addressLine4, r.city]
        .map(s => (s ?? '').trim())
        .filter(Boolean)
        .join(', ');
    out.push({ uprn, display, postcode: (r.postcode ?? '').trim() || postcode });
  }
  return out;
}

/** Today's date in London as YYYY-MM-DD. */
function londonToday(now: Date): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Europe/London', year: 'numeric', month: '2-digit', day: '2-digit',
  }).format(now);
}

/** Turn the per-service responses into upcoming collections. */
export function servicesToCollections(
  responses: ReadonlyArray<{ stream: DorsetStream; data: DorsetServiceResponse | null }>,
  now: Date = new Date(),
): BinCollection[] {
  const today = londonToday(now);
  const out: BinCollection[] = [];
  for (const { stream, data } of responses) {
    for (const v of data?.values ?? []) {
      const date = (v.dateNextVisit ?? '').slice(0, 10);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || date < today) continue;
      out.push({
        bin_type: stream.bin_type,
        date,
        colour: stream.colour,
        frequency: inferFrequency(v.frequency ?? ''),
        notes: stream.label,
      });
    }
  }
  return dedupeCollections(out).sort((a, b) => a.date.localeCompare(b.date));
}

async function loadPage(): Promise<DorsetPageContext> {
  const res = await fetch(PAGE_URL, {
    headers: { 'User-Agent': BROWSER_UA, Accept: 'text/html' },
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  if (!res.ok) throw new Error(`Dorset: page HTTP ${res.status}`);
  return parsePageContext(await res.text(), cookieHeader(res));
}

async function fetchService(stream: DorsetStream, uprn: string): Promise<DorsetServiceResponse | null> {
  const res = await fetch(`${GEO_API}/${stream.service}/${uprn}`, {
    headers: { 'User-Agent': BROWSER_UA, Accept: 'application/json' },
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  // The API answers 404 when a property has no such service.
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`Dorset: geo API HTTP ${res.status}`);
  try {
    return (await res.json()) as DorsetServiceResponse;
  } catch {
    throw new Error('Dorset: unexpected geo API response');
  }
}

export const dorsetAdapter: BinAdapter = {
  async lookupAddresses(rawPostcode: string): Promise<BinAddress[]> {
    const postcode = normalisePostcode(rawPostcode);
    const ctx = await loadPage();
    const body = new URLSearchParams({
      companyId: ctx.companyId,
      postcode,
      fallbackToNationalLookup: 'false',
      p_auth: ctx.authToken,
    });
    const headers: Record<string, string> = {
      'User-Agent': BROWSER_UA,
      'Content-Type': 'application/x-www-form-urlencoded',
      Accept: 'application/json',
      Referer: PAGE_URL,
    };
    if (ctx.cookies) headers.Cookie = ctx.cookies;
    const res = await fetch(ADDRESS_URL, {
      method: 'POST',
      headers,
      body: body.toString(),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (!res.ok) throw new Error(`Dorset: address search HTTP ${res.status}`);
    let data: unknown;
    try {
      data = await res.json();
    } catch {
      throw new Error('Dorset: unexpected address response');
    }
    if (!Array.isArray(data)) throw new Error('Dorset: unexpected address response');
    return rowsToAddresses(data as DorsetAddressRow[], postcode);
  },

  async getCollections(address: BinAddress): Promise<BinCollection[]> {
    const uprn = String(address.uprn).trim();
    if (!/^\d+$/.test(uprn)) throw new Error('Dorset: invalid UPRN');
    const responses = await Promise.all(
      STREAMS.map(async stream => ({ stream, data: await fetchService(stream, uprn) })),
    );
    return servicesToCollections(responses);
  },
};

export { GSS_CODE as DORSET_GSS_CODE };
