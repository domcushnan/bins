/**
 * Arun District Council bin day adapter.
 * GSS: E07000224
 *
 * Arun's "When are my bins collected" service (www1.arun.gov.uk) is a small
 * GOV.UK-style form app. State lives in a signed session cookie, so each
 * lookup runs its own tiny cookie jar:
 *
 *   1. GET  /when-are-my-bins-collected/           → session cookie
 *   2. POST /when-are-my-bins-collected/postcode   postcode=<pc>
 *        302 → /select   (an error summary at 200 means "no such postcode")
 *   3. GET  /when-are-my-bins-collected/select     → <select name="address">,
 *        option values are UPRNs
 *   4. POST /when-are-my-bins-collected/select     address=<uprn>
 *        302 → /collections
 *   5. GET  /when-are-my-bins-collected/collections → table of
 *        "<type> collection" / dd/mm/yyyy rows (next date per stream;
 *        the page leaves out anything due today)
 */

import type { BinAdapter } from './base';
import type { BinAddress, BinCollection } from '../types';
import {
  dedupeCollections,
  inferBinType,
  normalisePostcode,
  parseUkDate,
  redactUrl,
  safeFetch,
} from '../parsing';
import { decodeHtmlText, londonToday } from './_localgov-strict';

const GSS_CODE = 'E07000224';
const BASE = 'https://www1.arun.gov.uk/when-are-my-bins-collected';
const TAG = 'arun';

/** Read the address options from the /select page. Throws if the form is missing. */
export function parseAddressSelect(html: string, postcode: string): BinAddress[] {
  const select = /<select\b[^>]*name="address"[^>]*>([\s\S]*?)<\/select>/i.exec(html);
  if (!select) throw new Error('Arun bins: address list missing from page');
  const out: BinAddress[] = [];
  const seen = new Set<string>();
  const optRe = /<option\b[^>]*value="(\d+)"[^>]*>([\s\S]*?)<\/option>/gi;
  let m: RegExpExecArray | null;
  while ((m = optRe.exec(select[1])) !== null) {
    const uprn = m[1];
    const display = decodeHtmlText(m[2]);
    if (!display || seen.has(uprn)) continue;
    seen.add(uprn);
    out.push({ uprn, display, postcode });
  }
  return out;
}

/** The page names streams, not bins; only trust a colour the label spells out. */
function colourFor(label: string): string {
  return /\b(green|blue|grey|black|brown)\b/i.exec(label)?.[1].toLowerCase() ?? 'unknown';
}

/** Parse the "Next collection dates" table. Throws if the table is missing. */
export function parseCollectionsTable(html: string, now: Date = new Date()): BinCollection[] {
  const table = /<table\b[^>]*class="[^"]*govuk-table[^"]*"[^>]*>([\s\S]*?)<\/table>/i.exec(html);
  if (!table) throw new Error('Arun bins: collections table missing from page');
  const body = /<tbody\b[^>]*>([\s\S]*?)<\/tbody>/i.exec(table[1])?.[1] ?? '';
  const today = londonToday(now);
  const out: BinCollection[] = [];
  const rowRe = /<tr\b[^>]*>([\s\S]*?)<\/tr>/gi;
  let m: RegExpExecArray | null;
  while ((m = rowRe.exec(body)) !== null) {
    const cells = [...m[1].matchAll(/<t[hd]\b[^>]*>([\s\S]*?)<\/t[hd]>/gi)].map(c => decodeHtmlText(c[1]));
    if (cells.length < 2) continue;
    const [label, when] = cells;
    const date = parseUkDate(when, now);
    if (!label || !date || date < today) continue;
    const bin_type = /rubbish/i.test(label) ? 'general' : inferBinType(label);
    out.push({
      bin_type,
      date,
      colour: colourFor(label),
      frequency: 'unknown',
      notes: label,
    });
  }
  return dedupeCollections(out).sort((a, b) => a.date.localeCompare(b.date));
}

/** One visit to the form: a cookie jar plus GET and form-POST helpers. */
class FormSession {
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
    const h: Record<string, string> = { Accept: 'text/html,application/xhtml+xml', ...extra };
    if (this.cookies.size) h.Cookie = [...this.cookies].map(([k, v]) => `${k}=${v}`).join('; ');
    return h;
  }

  /** Returns the final page and the path it came from (after one redirect hop). */
  async request(url: string, form?: Record<string, string>): Promise<{ html: string; url: string }> {
    const res = await safeFetch(url, {
      method: form ? 'POST' : 'GET',
      body: form ? new URLSearchParams(form).toString() : undefined,
      headers: this.headers(form ? { 'Content-Type': 'application/x-www-form-urlencoded', Referer: url } : {}),
      redirect: 'manual',
      tag: TAG,
    });
    if (!res) throw new Error(`Arun bins unreachable (${redactUrl(url)})`);
    this.remember(res);
    if (res.status >= 300 && res.status < 400) {
      const next = new URL(res.headers.get('location') || BASE, url).toString();
      return this.request(next);
    }
    if (!res.ok) throw new Error(`Arun bins HTTP ${res.status} (${redactUrl(url)})`);
    return { html: await res.text(), url };
  }
}

/** Steps 1-3. Returns the /select page, or null when the postcode is not recognised. */
async function searchPostcode(session: FormSession, postcode: string): Promise<string | null> {
  await session.request(`${BASE}/`);
  const res = await session.request(`${BASE}/postcode`, { postcode });
  if (/\/select(?:$|\?)/.test(new URL(res.url).pathname)) return res.html;
  if (/govuk-error-summary/.test(res.html)) return null;
  throw new Error('Arun bins: unexpected page after postcode search');
}

export const arunAdapter: BinAdapter = {
  async lookupAddresses(rawPostcode: string): Promise<BinAddress[]> {
    const postcode = normalisePostcode(rawPostcode);
    const html = await searchPostcode(new FormSession(), postcode);
    if (html === null) return [];
    return parseAddressSelect(html, postcode);
  },

  async getCollections(address: BinAddress): Promise<BinCollection[]> {
    const postcode = normalisePostcode(address.postcode);
    const session = new FormSession();
    const html = await searchPostcode(session, postcode);
    if (html === null) throw new Error('Arun bins: postcode no longer recognised');
    if (!parseAddressSelect(html, postcode).some(a => a.uprn === address.uprn)) {
      throw new Error('Arun bins: property no longer listed for its postcode');
    }
    const res = await session.request(`${BASE}/select`, { address: address.uprn });
    return parseCollectionsTable(res.html);
  },
};

export { GSS_CODE as ARUN_GSS_CODE };
