/**
 * Cheshire West and Chester Council bin day adapter.
 * GSS: E06000050
 *
 * The council's "Your bin collection" form runs on Granicus AchieveForms
 * (my.cheshirewestandchester.gov.uk). The form's own lookups do all the work,
 * so we call them the way the form does:
 *
 *   1. GET  /authapi/isauthenticated?uri=…&hostname=…  → { "auth-session": sid }
 *   2. POST /apibroker/runLookup?id=580f214c7f5b5&sid=…  (postcode_search)
 *        → rows_data keyed by UPRN: { display, uprn, … }
 *   3. POST /apibroker/runLookup?id=609b918c7dd6d&sid=…
 *        → rows_data[0].AuthenticateResponse, a short-lived Bartec token
 *   4. POST /apibroker/runLookup?id=6101d23110243&sid=…  (UPRN + token)
 *        → rows_data: { serviceType, collectionDateTime, … } for the past and
 *          coming months. We keep today onwards.
 *
 * Containers: black bin (general), blue-lidded bin (paper, card, cartons),
 * red-lidded bin (other recycling), brown food caddy, green garden bin.
 */

import type { BinAdapter } from './base';
import type { BinAddress, BinCollection } from '../types';
import { BROWSER_UA, normalisePostcode } from '../parsing';
import { londonDateKey } from '../collection-time';

const GSS_CODE = 'E06000050';
const HOST = 'my.cheshirewestandchester.gov.uk';
const BASE = `https://${HOST}`;
const FORM_URI = `${BASE}/fillform/?iframe_id=fillform-frame-1&db_id=`;
const SECTION = 'Whats your collection day?';
const ADDRESS_LOOKUP = '580f214c7f5b5';
const TOKEN_LOOKUP = '609b918c7dd6d';
const SCHEDULE_LOOKUP = '6101d23110243';
const TIMEOUT_MS = 25_000;

export interface CwacAddressRow {
  display?: string;
  uprn?: string;
  postcode?: string;
}

export interface CwacJobRow {
  serviceType?: string;
  taskName?: string;
  collectionDateTime?: string;
}

interface LookupResponse {
  integration?: {
    transformed?: {
      error?: unknown;
      rows_data?: Record<string, Record<string, unknown>> | unknown[];
    };
  };
}

function rowsOf<T>(json: LookupResponse): T[] {
  const rows = json.integration?.transformed?.rows_data;
  if (rows === undefined || rows === null) throw new Error('Cheshire West: lookup returned no rows_data');
  return (Array.isArray(rows) ? rows : Object.values(rows)) as T[];
}

export function cwacRowsToAddresses(rows: CwacAddressRow[], postcode: string): BinAddress[] {
  const seen = new Set<string>();
  const out: BinAddress[] = [];
  for (const r of rows) {
    const uprn = String(r.uprn ?? '').trim();
    const display = String(r.display ?? '').replace(/\s+/g, ' ').trim();
    if (!/^\d+$/.test(uprn) || !display || seen.has(uprn)) continue;
    seen.add(uprn);
    out.push({ uprn, display, postcode: r.postcode?.trim() || postcode });
  }
  return out;
}

interface ServiceInfo {
  bin_type: BinCollection['bin_type'];
  colour: string;
  frequency: BinCollection['frequency'];
  label: string;
}

function serviceFor(name: string): ServiceInfo | null {
  if (/^Empty Black Sacks$/i.test(name.trim())) return { bin_type:'general', colour:'black', frequency:'unknown', label:'Black sacks · General waste' };
  if (/caddy|food/i.test(name)) return { bin_type: 'food', colour: 'brown', frequency: 'weekly', label: 'Food caddy' };
  if (/garden/i.test(name)) return { bin_type: 'garden', colour: 'green', frequency: 'fortnightly', label: 'Garden waste' };
  if (/\bblue\b/i.test(name)) return { bin_type: 'recycling', colour: 'blue', frequency: 'fortnightly', label: 'Paper, card and cartons' };
  if (/\bred\b/i.test(name)) return { bin_type: 'recycling', colour: 'red', frequency: 'fortnightly', label: 'Mixed recycling' };
  if (/recycl/i.test(name)) return { bin_type: 'recycling', colour: 'unknown', frequency: 'fortnightly', label: 'Recycling' };
  if (/domestic|general|refuse|residual/i.test(name)) return { bin_type: 'general', colour: 'black', frequency: 'fortnightly', label: 'General waste' };
  return null;
}

/**
 * Upcoming collections from the Bartec job rows. Blue- and red-lidded bins
 * are both recycling and often share a day, so they are kept apart by colour.
 */
export function cwacJobsToCollections(rows: CwacJobRow[], now: Date = new Date()): BinCollection[] {
  const today = londonDateKey(now);
  const seen = new Set<string>();
  const out: BinCollection[] = [];
  for (const r of rows) {
    const date = String(r.collectionDateTime ?? '').slice(0, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || date < today) continue;
    const name = String(r.serviceType || r.taskName || '');
    const svc = serviceFor(name);
    if (!svc) continue;
    const key = `${date}:${svc.bin_type}:${svc.colour}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ dateSource:'council', bin_type: svc.bin_type, date, colour: svc.colour, frequency: svc.frequency, notes: svc.label });
  }
  return out.sort((a, b) => a.date.localeCompare(b.date) || a.bin_type.localeCompare(b.bin_type));
}

/** One AchieveForms session: the sid plus any cookies the platform sets. */
class FormSession {
  private cookies = new Map<string, string>();
  private sid = '';

  private remember(res: Response) {
    const list = typeof res.headers.getSetCookie === 'function' ? res.headers.getSetCookie() : [];
    for (const c of list) {
      const [pair] = c.split(';');
      const eq = pair.indexOf('=');
      if (eq > 0) this.cookies.set(pair.slice(0, eq).trim(), pair.slice(eq + 1).trim());
    }
  }

  private headers(extra: Record<string, string>): Record<string, string> {
    const h: Record<string, string> = {
      'User-Agent': BROWSER_UA,
      'X-Requested-With': 'XMLHttpRequest',
      Referer: FORM_URI,
      ...extra,
    };
    if (this.cookies.size) h.Cookie = [...this.cookies].map(([k, v]) => `${k}=${v}`).join('; ');
    return h;
  }

  async start(): Promise<void> {
    const params = new URLSearchParams({ uri: FORM_URI, hostname: HOST, withCredentials: 'true' });
    const res = await fetch(`${BASE}/authapi/isauthenticated?${params}`, {
      headers: this.headers({ Accept: 'application/json' }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    this.remember(res);
    if (!res.ok) throw new Error(`Cheshire West: auth HTTP ${res.status}`);
    const json = (await res.json()) as { 'auth-session'?: string };
    if (!json['auth-session']) throw new Error('Cheshire West: no auth session');
    this.sid = json['auth-session'];
  }

  async lookup(id: string, fields: Record<string, string>): Promise<LookupResponse> {
    const params = new URLSearchParams({
      id,
      repeat_against: '',
      noRetry: 'false',
      getOnlyTokens: 'undefined',
      log_id: '',
      app_name: 'AF-Renderer::Self',
      _: String(Date.now()),
      sid: this.sid,
    });
    const formValues: Record<string, { value: string }> = {};
    for (const [k, v] of Object.entries(fields)) formValues[k] = { value: v };
    const res = await fetch(`${BASE}/apibroker/runLookup?${params}`, {
      method: 'POST',
      headers: this.headers({
        'Content-Type': 'application/json',
        Accept: 'application/json, text/javascript, */*; q=0.01',
        Origin: BASE,
      }),
      body: JSON.stringify({ formValues: { [SECTION]: formValues } }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    this.remember(res);
    if (!res.ok) throw new Error(`Cheshire West: lookup HTTP ${res.status}`);
    return (await res.json()) as LookupResponse;
  }
}

export const cheshireWestAdapter: BinAdapter = {
  async lookupAddresses(rawPostcode: string): Promise<BinAddress[]> {
    const postcode = normalisePostcode(rawPostcode);
    const session = new FormSession();
    await session.start();
    const json = await session.lookup(ADDRESS_LOOKUP, { postcode_search: postcode });
    return cwacRowsToAddresses(rowsOf<CwacAddressRow>(json), postcode);
  },

  async getCollections(address: BinAddress): Promise<BinCollection[]> {
    const session = new FormSession();
    await session.start();
    // The Bartec token occasionally comes back stale and the schedule lookup
    // then answers with no rows at all, so an empty answer is retried once
    // with a fresh token before we believe it.
    let rows: CwacJobRow[] = [];
    for (let attempt = 0; attempt < 2 && rows.length === 0; attempt++) {
      const auth = rowsOf<{ AuthenticateResponse?: string }>(await session.lookup(TOKEN_LOOKUP, {}));
      const token = auth[0]?.AuthenticateResponse;
      if (!token) throw new Error('Cheshire West: no collection service token');
      const json = await session.lookup(SCHEDULE_LOOKUP, { UPRN: address.uprn, AuthenticateResponse: token });
      rows = rowsOf<CwacJobRow>(json);
    }
    return cwacJobsToCollections(rows);
  },
};

export { GSS_CODE as CHESHIRE_WEST_GSS_CODE };
