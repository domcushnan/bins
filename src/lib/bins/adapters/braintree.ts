/**
 * Braintree District Council bin day adapter.
 * GSS: E07000067
 *
 * braintree.gov.uk's "Find your bin collection day" is a Jadu XForms
 * Professional form (/xfp/form/554). It is a server-rendered postback flow;
 * state lives in the session cookie plus a per-page `__token`:
 *
 *   1. GET  /xfp/form/554                      → cookie + __token
 *   2. POST /xfp/form/554 (postcode + "callback" lookup button)
 *        → same page with a <select> of addresses, option value = UPRN
 *   3. POST /xfp/form/554 (postcode + chosen UPRN + next=Next)
 *        → "Your next bin collection dates": one .date_display card per
 *          stream, an <h3> name like "Mixed recycling (blue-lidded bin)" and a
 *          <p>DD/MM/YYYY</p> (empty when the property has no such service)
 *
 * Each stream gives only its next date. getCollections replays all three
 * steps because the form keeps no addressable result page.
 */

import type { BinAdapter } from './base';
import type { BinAddress, BinCollection } from '../types';
import { BROWSER_UA, normalisePostcode, parseUkDate } from '../parsing';

const GSS_CODE = 'E07000067';
const FORM_URL = 'https://www.braintree.gov.uk/xfp/form/554';
const QUESTION = 'qe15dda0155d237d1ea161004d1839e3369ed4831';
const POSTCODE_FIELD = `${QUESTION}_0_0`;
const ADDRESS_FIELD = `${QUESTION}_1_0`;
const TIMEOUT_MS = 20_000;

function decode(s: string): string {
  return s
    .replace(/<br\s*\/?>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&#0?39;|&apos;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&nbsp;/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function londonToday(now: Date): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Europe/London', year: 'numeric', month: '2-digit', day: '2-digit',
  }).format(now);
}

export function extractBraintreeToken(html: string): string | null {
  return /name="__token"\s+value="([^"]+)"/.exec(html)?.[1] ?? null;
}

export function parseBraintreeAddresses(html: string, postcode: string): BinAddress[] {
  const select = new RegExp(`<select[^>]*name="${ADDRESS_FIELD}"[^>]*>([\\s\\S]*?)</select>`).exec(html);
  if (!select) return [];
  const out: BinAddress[] = [];
  const re = /<option\s+value="(\d+)"[^>]*>([^<]*)<\/option>/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(select[1]))) {
    const display = decode(m[2]);
    // The list ends with an "I cannot find my property" escape option.
    if (display && !/cannot find/i.test(display)) out.push({ uprn: m[1], display, postcode });
  }
  return out;
}

function streamFor(name: string): Pick<BinCollection, 'bin_type' | 'colour' | 'frequency'> {
  const colour = /\((\w+)(?:-lidded)?\s+bin\)/i.exec(name)?.[1]?.toLowerCase();
  if (/non-recyclable|general|refuse|rubbish|residual/i.test(name)) {
    return { bin_type: 'general', colour: colour ?? 'grey', frequency: 'fortnightly' };
  }
  if (/food/i.test(name)) return { bin_type: 'food', colour: colour ?? 'unknown', frequency: 'weekly' };
  if (/garden/i.test(name)) return { bin_type: 'garden', colour: colour ?? 'green', frequency: 'fortnightly' };
  if (/glass/i.test(name)) return { bin_type: 'glass', colour: colour ?? 'unknown', frequency: 'unknown' };
  if (/recycl|paper|card/i.test(name)) return { bin_type: 'recycling', colour: colour ?? 'unknown', frequency: 'fortnightly' };
  return { bin_type: 'other', colour: colour ?? 'unknown', frequency: 'unknown' };
}

export function parseBraintreeCollections(html: string, now: Date = new Date()): BinCollection[] {
  const today = londonToday(now);
  const out: BinCollection[] = [];
  const re = /<div class="date_display"[^>]*>([\s\S]*?)<\/div>/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(html))) {
    const name = decode(/<h3[^>]*>([\s\S]*?)<\/h3>/.exec(m[1])?.[1] ?? '');
    const raw = decode(/<p[^>]*>([\s\S]*?)<\/p>/.exec(m[1])?.[1] ?? '');
    if (!name || !raw) continue;
    const date = parseUkDate(raw, now);
    if (!date || date < today) continue;
    out.push({ ...streamFor(name), date, notes: name });
  }
  return out.sort((a, b) => a.date.localeCompare(b.date));
}

/** One form session: a cookie jar and the latest page token. */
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
    const h: Record<string, string> = { 'User-Agent': BROWSER_UA, Accept: 'text/html', ...extra };
    if (this.cookies.size) h.Cookie = [...this.cookies].map(([k, v]) => `${k}=${v}`).join('; ');
    return h;
  }

  async send(form?: Record<string, string>): Promise<string> {
    let body: FormData | undefined;
    if (form) {
      body = new FormData();
      for (const [k, v] of Object.entries(form)) body.append(k, v);
    }
    const res = await fetch(FORM_URL, {
      method: form ? 'POST' : 'GET',
      headers: this.headers(form ? { Referer: FORM_URL } : {}),
      body,
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    this.remember(res);
    if (!res.ok) throw new Error(`Braintree bin lookup: HTTP ${res.status}`);
    const html = await res.text();
    if (/service you are using has been interrupted/i.test(html)) {
      throw new Error('Braintree bin lookup: form reported a technical fault');
    }
    return html;
  }
}

function requireToken(html: string): string {
  const token = extractBraintreeToken(html);
  if (!token) throw new Error('Braintree bin lookup: no form token');
  return token;
}

async function searchPostcode(session: FormSession, postcode: string): Promise<string> {
  const start = await session.send();
  const html = await session.send({
    __token: requireToken(start),
    page: /name="page"[^>]*value="(\d+)"/.exec(start)?.[1] ?? '5730',
    locale: 'en_GB',
    injectedParams: '{"formID":"554"}',
    [POSTCODE_FIELD]: postcode,
    callback: JSON.stringify({ action: 'ic', element: QUESTION, data: 0, tableRow: -1 }),
  });
  if (!html.includes(`name="${ADDRESS_FIELD}"`) && !html.includes(`name="${POSTCODE_FIELD}"`)) {
    throw new Error('Braintree bin lookup: unexpected search page');
  }
  return html;
}

export const braintreeAdapter: BinAdapter = {
  async lookupAddresses(rawPostcode: string): Promise<BinAddress[]> {
    const postcode = normalisePostcode(rawPostcode);
    const html = await searchPostcode(new FormSession(), postcode);
    return parseBraintreeAddresses(html, postcode);
  },

  async getCollections(address: BinAddress): Promise<BinCollection[]> {
    const uprn = String(address.uprn).trim();
    if (!/^\d+$/.test(uprn)) throw new Error('Braintree bin lookup: invalid UPRN');
    const postcode = normalisePostcode(address.postcode);
    const session = new FormSession();
    const search = await searchPostcode(session, postcode);
    if (!parseBraintreeAddresses(search, postcode).some(a => a.uprn === uprn)) {
      throw new Error('Braintree bin lookup: address not offered for postcode');
    }
    const html = await session.send({
      __token: requireToken(search),
      page: /name="page"[^>]*value="(\d+)"/.exec(search)?.[1] ?? '5730',
      locale: 'en_GB',
      [POSTCODE_FIELD]: postcode,
      [ADDRESS_FIELD]: uprn,
      next: 'Next',
    });
    if (!/date_display/.test(html)) throw new Error('Braintree bin lookup: no schedule on result page');
    return parseBraintreeCollections(html);
  },
};

export { GSS_CODE as BRAINTREE_GSS_CODE };
