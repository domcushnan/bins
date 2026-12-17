/**
 * Slough Borough Council bin day adapter.
 * GSS: E06000039
 *
 * Slough's waste "Public Dashboard" (waste.slough.gov.uk) is an ASP.NET
 * Razor Pages app. It is a small postback flow, no browser needed:
 *
 *   1. GET  /PublicDashboard                        → antiforgery cookie + token
 *   2. POST /PublicDashboard?handler=SearchPostcode → 302, then GET the page;
 *      premises are embedded as JSON in `ejs.data.DataUtil.parse.isJson([...])`
 *   3. POST /PublicDashboard?handler=SelectPrem     → 302, then GET the page;
 *      the schedule's events are the JSON array after `eventSettings`
 *
 * State lives in the session cookie, so each lookup runs its own small jar.
 * The UPRN we store is the dashboard's numeric UPRN.
 */

import type { BinAdapter } from './base';
import type { BinAddress, BinCollection } from '../types';
import { BROWSER_UA, dedupeCollections, normalisePostcode } from '../parsing';

const GSS_CODE = 'E06000039';
const BASE_URL = 'https://waste.slough.gov.uk/PublicDashboard';
const JSON_MARKER = 'ejs.data.DataUtil.parse.isJson(';
const TIMEOUT_MS = 20_000;

export interface SloughPremises {
  UPRN: number | string;
  Premises?: string;
  Address1?: string;
  Street?: string;
  Locality?: string;
  Town?: string;
  PostCode?: string;
}

export interface SloughEvent {
  Subject?: string;
  StartTime?: string;
  Status?: string;
}

/** Pull the JSON array that follows the first marker after `after`. */
export function extractEmbeddedJson<T>(html: string, after?: string): T[] {
  const from = after ? html.indexOf(after) : 0;
  if (from < 0) return [];
  const i = html.indexOf(JSON_MARKER, from);
  if (i < 0) return [];
  const s = html.slice(i + JSON_MARKER.length);
  if (s[0] !== '[') return [];
  let depth = 0;
  let inString = false;
  for (let e = 0; e < s.length; e++) {
    const c = s[e];
    if (inString) {
      if (c === '\\') e++;
      else if (c === '"') inString = false;
      continue;
    }
    if (c === '"') inString = true;
    else if (c === '[') depth++;
    else if (c === ']' && --depth === 0) {
      return JSON.parse(s.slice(0, e + 1)) as T[];
    }
  }
  return [];
}

function extractToken(html: string): string | null {
  const m =
    /name="__RequestVerificationToken"[^>]*value="([^"]+)"/.exec(html) ??
    /value="([^"]+)"[^>]*name="__RequestVerificationToken"/.exec(html);
  return m ? m[1] : null;
}

function uprnString(u: number | string): string {
  return String(Math.trunc(Number(u)));
}

export function premisesToAddresses(premises: SloughPremises[], postcode: string): BinAddress[] {
  return premises
    .filter(p => p.UPRN !== undefined && p.UPRN !== null && !Number.isNaN(Number(p.UPRN)))
    .map(p => {
      const first = (p.Premises || p.Address1 || '').trim();
      const parts = [first];
      if (p.Street && !first.toUpperCase().includes(p.Street.toUpperCase())) parts.push(p.Street);
      if (p.Town && !first.toUpperCase().includes(p.Town.toUpperCase())) parts.push(p.Town);
      return {
        uprn: uprnString(p.UPRN),
        display: parts.filter(Boolean).join(', '),
        postcode: p.PostCode?.trim() || postcode,
      };
    });
}

function binTypeFor(subject: string): BinCollection['bin_type'] {
  if (/food/i.test(subject)) return 'food';
  if (/garden/i.test(subject)) return 'garden';
  if (/glass/i.test(subject)) return 'glass';
  if (/recycl/i.test(subject)) return 'recycling';
  if (/waste|refuse|rubbish|general/i.test(subject)) return 'general';
  return 'other';
}

function colourFor(type: BinCollection['bin_type']): string {
  switch (type) {
    case 'general': return 'grey';
    case 'recycling': return 'green';
    case 'garden': return 'green';
    case 'food': return 'red';
    default: return 'unknown';
  }
}

export function eventsToCollections(events: SloughEvent[], today: Date = new Date()): BinCollection[] {
  const todayIso = today.toISOString().slice(0, 10);
  const out: BinCollection[] = [];
  for (const ev of events) {
    const date = ev.StartTime?.slice(0, 10);
    if (!date || !/^\d{4}-\d{2}-\d{2}$/.test(date) || date < todayIso) continue;
    const subject = (ev.Subject ?? '').trim();
    const bin_type = binTypeFor(subject);
    out.push({
      bin_type,
      date,
      colour: colourFor(bin_type),
      frequency: 'unknown',
      notes: subject ? subject.charAt(0) + subject.slice(1).toLowerCase() : undefined,
    });
  }
  return dedupeCollections(out).sort((a, b) => a.date.localeCompare(b.date));
}

/** A tiny cookie-carrying client for one dashboard session. */
class DashboardSession {
  private cookies = new Map<string, string>();

  private remember(res: Response) {
    const list = typeof res.headers.getSetCookie === 'function' ? res.headers.getSetCookie() : [];
    for (const c of list) {
      const [pair] = c.split(';');
      const eq = pair.indexOf('=');
      if (eq > 0) this.cookies.set(pair.slice(0, eq).trim(), pair.slice(eq + 1).trim());
    }
  }

  private headers(extra: Record<string, string> = {}): Record<string, string> {
    const h: Record<string, string> = { 'User-Agent': BROWSER_UA, ...extra };
    if (this.cookies.size) h.Cookie = [...this.cookies].map(([k, v]) => `${k}=${v}`).join('; ');
    return h;
  }

  async get(url: string): Promise<string> {
    const res = await fetch(url, {
      headers: this.headers(),
      redirect: 'manual',
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    this.remember(res);
    if (!res.ok) throw new Error(`Slough dashboard HTTP ${res.status}`);
    return res.text();
  }

  /** POST a form; follows the 302 back to the dashboard with a GET. */
  async post(url: string, form: Record<string, string>): Promise<string> {
    const res = await fetch(url, {
      method: 'POST',
      headers: this.headers({
        'Content-Type': 'application/x-www-form-urlencoded',
        Referer: BASE_URL,
      }),
      body: new URLSearchParams(form).toString(),
      redirect: 'manual',
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    this.remember(res);
    if (res.status >= 300 && res.status < 400) {
      const loc = res.headers.get('location') || BASE_URL;
      return this.get(new URL(loc, BASE_URL).toString());
    }
    if (!res.ok) throw new Error(`Slough dashboard HTTP ${res.status}`);
    return res.text();
  }
}

async function searchPostcode(session: DashboardSession, postcode: string): Promise<string> {
  const start = await session.get(BASE_URL);
  const token = extractToken(start);
  if (!token) throw new Error('Slough dashboard: no form token');
  return session.post(`${BASE_URL}?handler=SearchPostcode`, {
    SelectedPostcode: postcode,
    __RequestVerificationToken: token,
  });
}

export const sloughAdapter: BinAdapter = {
  async lookupAddresses(rawPostcode: string): Promise<BinAddress[]> {
    const postcode = normalisePostcode(rawPostcode);
    const html = await searchPostcode(new DashboardSession(), postcode);
    return premisesToAddresses(extractEmbeddedJson<SloughPremises>(html), postcode);
  },

  async getCollections(address: BinAddress): Promise<BinCollection[]> {
    const postcode = normalisePostcode(address.postcode);
    const session = new DashboardSession();
    const results = await searchPostcode(session, postcode);
    const token = extractToken(results);
    if (!token) throw new Error('Slough dashboard: no form token after search');
    const html = await session.post(`${BASE_URL}?handler=SelectPrem`, {
      SelectedPostcode: postcode,
      SelectedPremises: uprnString(address.uprn),
      __RequestVerificationToken: token,
    });
    return eventsToCollections(extractEmbeddedJson<SloughEvent>(html, 'eventSettings'));
  },
};

export { GSS_CODE as SLOUGH_GSS_CODE };
