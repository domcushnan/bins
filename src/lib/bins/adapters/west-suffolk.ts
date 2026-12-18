/**
 * West Suffolk Council bin day adapter.
 * GSS: E07000245
 *
 * "My West Suffolk" (maps.westsuffolk.gov.uk) is an Astun iShare site.
 *
 *   1. GET /getdata.aspx?RequestType=LocationSearch&location=<postcode>
 *        → { columns: [UniqueId, …, DisplayName, …], data: [[…], …] }
 *      The search is fuzzy, so we keep rows whose address ends in the
 *      postcode. An empty body means no match.
 *   2. GET /MyWestSuffolk.aspx?action=SetAddress&UniqueId=<uprn>
 *        → 302 with session cookies that hold the chosen property
 *   3. GET /MyWestSuffolk.aspx with those cookies → the "My house" page; the
 *      "Bin collection days" panel lists "<Colour> Bins: Weekday 23rd December".
 *
 * Bins: black (general), blue (mixed recycling), green-lidded (paper and
 * card), brown (garden, by subscription), food caddy.
 */

import type { BinAdapter } from './base';
import type { BinAddress, BinCollection } from '../types';
import { assertNotBlocked, normalisePostcode, parseUkDate, safeFetch } from '../parsing';
import { londonDateKey } from '../collection-time';

const GSS_CODE = 'E07000245';
const BASE = 'https://maps.westsuffolk.gov.uk';
const TAG = 'West Suffolk';

interface LocationSearch {
  columns?: string[];
  data?: unknown[][];
}

function squash(s: string): string {
  return s.replace(/<[^>]+>/g, '').toUpperCase().replace(/\s+/g, '');
}

export function westSuffolkAddresses(json: LocationSearch, postcode: string): BinAddress[] {
  const cols = json.columns ?? [];
  const idIdx = cols.indexOf('UniqueId');
  const nameIdx = cols.indexOf('DisplayName');
  if (idIdx < 0 || nameIdx < 0) throw new Error(`${TAG}: unexpected address search columns`);
  const want = squash(postcode);
  const seen = new Set<string>();
  const out: BinAddress[] = [];
  for (const row of json.data ?? []) {
    const uprn = String(row[idIdx] ?? '').trim();
    const raw = String(row[nameIdx] ?? '').replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim();
    if (!/^\d+$/.test(uprn) || !squash(raw).endsWith(want) || seen.has(uprn)) continue;
    seen.add(uprn);
    const display = raw.replace(/,?\s*[A-Z]{1,2}\d[A-Z\d]?\s*\d[A-Z]{2}\s*$/i, '').trim();
    out.push({ uprn, display: display || raw, postcode });
  }
  return out;
}

function classify(label: string): { bin_type: BinCollection['bin_type']; colour: string } {
  if (/food/i.test(label)) return { bin_type: 'food', colour: 'unknown' };
  if (/black/i.test(label)) return { bin_type: 'general', colour: 'black' };
  if (/blue/i.test(label)) return { bin_type: 'recycling', colour: 'blue' };
  if (/green/i.test(label)) return { bin_type: 'recycling', colour: 'green' };
  if (/brown/i.test(label)) return { bin_type: 'garden', colour: 'brown' };
  return { bin_type: 'other', colour: 'unknown' };
}

const NOTES: Partial<Record<string, string>> = {
  black: 'Black bin (general waste)',
  blue: 'Blue bin (mixed recycling)',
  green: 'Green-lidded bin (paper and card)',
  brown: 'Brown bin (garden waste)',
};

/** Parse the "Bin collection days" panel out of the My house page. */
export function westSuffolkCollections(html: string, now: Date = new Date()): BinCollection[] {
  const start = html.indexOf('Bin collection days');
  if (start < 0) throw new Error(`${TAG}: no bin collection panel on the page`);
  const panelStart = html.indexOf('atPanelData', start);
  const panelEnd = panelStart < 0 ? -1 : html.indexOf('</div>', panelStart);
  if (panelStart < 0 || panelEnd < 0) return [];
  const panel = html.slice(panelStart, panelEnd);

  const today = londonDateKey(now);
  const out: BinCollection[] = [];
  const re = /<strong>\s*([^<:]+?)\s*:\s*<\/strong>\s*([^<]+)/gi;
  for (let m = re.exec(panel); m; m = re.exec(panel)) {
    const label = m[1].replace(/\s+/g, ' ').trim();
    const date = parseUkDate(m[2].replace(/\s+/g, ' ').trim(), now);
    if (!date || date < today) continue;
    const { bin_type, colour } = classify(label);
    out.push({
      bin_type,
      date,
      colour,
      frequency: 'unknown',
      notes: NOTES[colour] ?? (bin_type === 'food' ? 'Food caddy' : label),
    });
  }
  return out.sort((a, b) => a.date.localeCompare(b.date));
}

function cookiesFrom(res: Response): string {
  const list = typeof res.headers.getSetCookie === 'function' ? res.headers.getSetCookie() : [];
  const jar = new Map<string, string>();
  for (const c of list) {
    const pair = c.split(';')[0];
    const eq = pair.indexOf('=');
    if (eq > 0) jar.set(pair.slice(0, eq).trim(), pair.slice(eq + 1).trim());
  }
  return [...jar].map(([k, v]) => `${k}=${v}`).join('; ');
}

export const westSuffolkAdapter: BinAdapter = {
  async lookupAddresses(rawPostcode: string): Promise<BinAddress[]> {
    const postcode = normalisePostcode(rawPostcode);
    const params = new URLSearchParams({
      RequestType: 'LocationSearch',
      location: postcode,
      pagesize: '200',
      startnum: '1',
      gettotals: 'false',
      mapsource: 'mapsources/MyHouse',
    });
    const res = await safeFetch(`${BASE}/getdata.aspx?${params}`, { tag: TAG });
    const body = res ? await res.text() : null;
    assertNotBlocked(res, body, TAG);
    if (!res!.ok) throw new Error(`${TAG}: address search HTTP ${res!.status}`);
    const text = (body ?? '').trim();
    if (!text) return [];
    let json: LocationSearch;
    try {
      json = JSON.parse(text) as LocationSearch;
    } catch {
      throw new Error(`${TAG}: unexpected address search response`);
    }
    return westSuffolkAddresses(json, postcode);
  },

  async getCollections(address: BinAddress): Promise<BinCollection[]> {
    const select = await safeFetch(
      `${BASE}/MyWestSuffolk.aspx?${new URLSearchParams({ action: 'SetAddress', UniqueId: address.uprn })}`,
      { tag: TAG, redirect: 'manual' },
    );
    if (!select) throw new Error(`${TAG}: property selection did not answer`);
    if (select.status >= 400) throw new Error(`${TAG}: property selection HTTP ${select.status}`);
    const cookie = cookiesFrom(select);
    if (!cookie) throw new Error(`${TAG}: property selection set no session`);

    const page = await safeFetch(`${BASE}/MyWestSuffolk.aspx`, { tag: TAG, headers: { Cookie: cookie } });
    if (!page) throw new Error(`${TAG}: My house page did not answer`);
    const html = await page.text();
    assertNotBlocked(page, html, TAG);
    if (!page.ok) throw new Error(`${TAG}: My house page HTTP ${page.status}`);
    return westSuffolkCollections(html);
  },
};

export { GSS_CODE as WEST_SUFFOLK_GSS_CODE };
