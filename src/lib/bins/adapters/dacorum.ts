/**
 * Dacorum Borough Council bin day adapter.
 * GSS: E07000096
 *
 * Dacorum's "My bin collections" checker (webapps.dacorum.gov.uk/bincollections)
 * is an ASP.NET WebForms page. Two postbacks, no browser needed:
 *
 *   1. GET  /bincollections/                         → __VIEWSTATE etc. + cookies
 *   2. POST txtBxPCode + btnFindAddr                 → <select lstBxAddrList>,
 *      each option's value is "{address} ;{UPRN}"
 *   3. POST lstBxAddrList + btnGetSchedules          → one block per bin:
 *      <strong>Blue bin and kerbside caddy</strong> … "Next collection on:" "Mon, 21 Dec 2026"
 *
 * getCollections repeats the postcode search to get fresh form state, then
 * picks the option whose UPRN matches. A "… and kerbside caddy" bin means
 * the food caddy goes out the same day, so it also yields a food entry.
 * "No schedule available" (flats, high streets), or a schedule header with no
 * bins under it, is a genuine empty result.
 */

import type { BinAdapter } from './base';
import type { BinAddress, BinCollection } from '../types';
import { BROWSER_UA, dedupeCollections, inferBinTypeWith, normalisePostcode, parseUkDate } from '../parsing';

const GSS_CODE = 'E07000096';
const BASE_URL = 'https://webapps.dacorum.gov.uk/bincollections/';
const TIMEOUT_MS = 20_000;
const POSTCODE_FIELD = 'ctl00$MainContent$txtBxPCode';
const ADDRESS_FIELD = 'ctl00$MainContent$lstBxAddrList';

function decodeEntities(s: string): string {
  return s
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCharCode(parseInt(n, 16)))
    .replace(/&quot;/g, '"')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&');
}

function londonToday(now: Date): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Europe/London', year: 'numeric', month: '2-digit', day: '2-digit',
  }).format(now);
}

/** The ASP.NET hidden fields (__VIEWSTATE, __EVENTVALIDATION, …) on a page. */
export function hiddenFields(html: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const m of html.matchAll(/<input\b[^>]*type="hidden"[^>]*>/gi)) {
    const name = /\bname="([^"]*)"/.exec(m[0])?.[1];
    const value = /\bvalue="([^"]*)"/.exec(m[0])?.[1] ?? '';
    if (name) out[decodeEntities(name)] = decodeEntities(value);
  }
  return out;
}

export interface DacorumOption { value: string; uprn: string; display: string }

/** Options from the address list; values look like "{address} ;{UPRN}". */
export function parseAddressOptions(html: string): DacorumOption[] {
  const select = /<select\b[^>]*name="ctl00\$MainContent\$lstBxAddrList"[^>]*>([\s\S]*?)<\/select>/i.exec(html);
  if (!select) return [];
  const out: DacorumOption[] = [];
  for (const m of select[1].matchAll(/<option\b[^>]*value="([^"]*)"[^>]*>([\s\S]*?)<\/option>/gi)) {
    const value = decodeEntities(m[1]);
    const semi = value.lastIndexOf(';');
    if (semi < 0) continue;
    const uprn = value.slice(semi + 1).trim();
    if (!/^\d+$/.test(uprn)) continue;
    const text = decodeEntities(m[2].replace(/<[^>]+>/g, '')).replace(/\s+/g, ' ').trim();
    const display = (text || value.slice(0, semi)).replace(/\s+/g, ' ').trim();
    out.push({ value, uprn, display });
  }
  return out;
}

function colourFor(label: string): string {
  const m = /\b(black|blue|green|grey|gray|brown|purple|red)\b/i.exec(label);
  if (!m) return 'unknown';
  return m[1].toLowerCase() === 'gray' ? 'grey' : m[1].toLowerCase();
}

/** Dacorum's bins by colour: grey (rubbish), blue (recycling), green (garden). */
const DACORUM_BINS: ReadonlyArray<readonly [RegExp, BinCollection['bin_type']]> = [
  [/food/i, 'food'],
  [/^grey\b|^black\b/i, 'general'],
  [/^blue\b/i, 'recycling'],
  [/^green\b|garden/i, 'garden'],
];

export function parseDacorumSchedule(html: string, now: Date = new Date()): BinCollection[] {
  const today = londonToday(now);
  const out: BinCollection[] = [];
  // Each "Next collection on:" belongs to the nearest <strong> label before it.
  const parts = html.split(/Next collection on:/i);
  for (let i = 1; i < parts.length; i++) {
    const labels = [...parts[i - 1].matchAll(/<strong>([^<]+)<\/strong>/gi)];
    const dateCell = /^\s*<\/div>\s*<div[^>]*>([^<]+)<\/div>/i.exec(parts[i]);
    if (!labels.length || !dateCell) continue;
    const label = decodeEntities(labels[labels.length - 1][1]).replace(/\s+/g, ' ').trim();
    const raw = decodeEntities(dateCell[1]).replace(/\s+/g, ' ').trim();
    const date = parseUkDate(raw.replace(/^[A-Za-z]+,\s*/, ''), now);
    if (!date || date < today) continue;
    const main = label.replace(/\s+and\s+kerbside\s+caddy\b.*$/i, '').trim();
    const bin_type = inferBinTypeWith(DACORUM_BINS, main);
    out.push({ bin_type, date, colour: colourFor(main), frequency: 'fortnightly', notes: main });
    if (/caddy/i.test(label) && bin_type !== 'food') {
      out.push({ bin_type: 'food', date, colour: 'unknown', frequency: 'weekly', notes: 'Kerbside food caddy' });
    }
  }
  return dedupeCollections(out).sort((a, b) => a.date.localeCompare(b.date));
}

/** One WebForms session: a cookie jar plus the last page's hidden fields. */
class WebFormsSession {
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

  async get(): Promise<string> {
    const res = await fetch(BASE_URL, { headers: this.headers(), signal: AbortSignal.timeout(TIMEOUT_MS) });
    this.remember(res);
    if (!res.ok) throw new Error(`Dacorum bin checker HTTP ${res.status}`);
    return res.text();
  }

  async post(page: string, form: Record<string, string>): Promise<string> {
    const res = await fetch(BASE_URL, {
      method: 'POST',
      headers: this.headers({ 'Content-Type': 'application/x-www-form-urlencoded', Referer: BASE_URL }),
      body: new URLSearchParams({ ...hiddenFields(page), ...form }).toString(),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    this.remember(res);
    if (!res.ok) throw new Error(`Dacorum bin checker HTTP ${res.status}`);
    return res.text();
  }
}

async function searchPostcode(session: WebFormsSession, postcode: string): Promise<string> {
  const start = await session.get();
  if (!start.includes('__VIEWSTATE') || !start.includes(POSTCODE_FIELD)) {
    throw new Error('Dacorum bin checker: unexpected start page');
  }
  const page = await session.post(start, {
    [POSTCODE_FIELD]: postcode,
    'ctl00$MainContent$btnFindAddr': 'Find me',
  });
  if (!page.includes(POSTCODE_FIELD)) throw new Error('Dacorum bin checker: unexpected search page');
  return page;
}

export const dacorumAdapter: BinAdapter = {
  async lookupAddresses(rawPostcode: string): Promise<BinAddress[]> {
    const postcode = normalisePostcode(rawPostcode);
    const page = await searchPostcode(new WebFormsSession(), postcode);
    const seen = new Set<string>();
    return parseAddressOptions(page)
      .filter(o => (seen.has(o.uprn) ? false : (seen.add(o.uprn), true)))
      .map(o => ({ uprn: o.uprn, display: o.display, postcode }));
  },

  async getCollections(address: BinAddress): Promise<BinCollection[]> {
    const postcode = normalisePostcode(address.postcode);
    const uprn = String(address.uprn).trim();
    const session = new WebFormsSession();
    const page = await searchPostcode(session, postcode);
    const option = parseAddressOptions(page).find(o => o.uprn === uprn);
    if (!option) throw new Error('Dacorum bin checker: address not found for postcode');
    const result = await session.post(page, {
      [POSTCODE_FIELD]: postcode,
      [ADDRESS_FIELD]: option.value,
      'ctl00$MainContent$btnGetSchedules': 'Continue',
    });
    if (!/Next collection on|No schedule available|usual collection day is|collection schedule for/i.test(result)) {
      throw new Error('Dacorum bin checker: unexpected schedule page');
    }
    return parseDacorumSchedule(result);
  },
};

export { GSS_CODE as DACORUM_GSS_CODE };
