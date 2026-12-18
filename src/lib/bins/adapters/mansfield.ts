/**
 * Mansfield District Council bin day adapter.
 * GSS: E07000174
 *
 * "Check your collection dates" is a Jadu XFP form (www.mansfield.gov.uk/xfp/
 * form/1339). The form finds addresses server-side; the page's own script
 * (WasteCollectionCalendar.js on portal.mansfield.gov.uk) then reads the
 * council's waste web service for the chosen UPRN, with a public key that
 * script carries.
 *
 *   lookupAddresses (one small cookie jar per lookup)
 *     1. GET  /xfp/form/1339 → hidden __token/page/… inputs, the postcode text
 *        input and the "callback" (find address) button
 *     2. POST the form back with the postcode and that callback
 *        → the same page with a <select> of addresses; option values are
 *          UPRNs ("0" is "My address was not found")
 *
 *   getCollections
 *     GET portal.mansfield.gov.uk/mdcwhitespacewebservice/WhiteSpaceWS.asmx/
 *         GetCollectionByUPRNAndDatePlus?apiKey=…&UPRN=…&ColFromDate=…&ColToDate=…
 *       → { Collections: [{ Service, Round, Day, Date: "21/12/2026 00:00:00" }] }
 *
 * Bin colours follow the council's bins page: green for general waste, blue
 * for recycling, brown for garden waste.
 */

import type { BinAdapter } from './base';
import type { BinAddress, BinCollection } from '../types';
import {
  assertNotBlocked,
  BROWSER_UA,
  dedupeCollections,
  normalisePostcode,
  parseUkDate,
  redactUrl,
  safeFetch,
} from '../parsing';
import { decodeHtmlText, londonToday } from './_localgov-strict';

export const MANSFIELD_GSS_CODE = 'E07000174';
const FORM_URL = 'https://www.mansfield.gov.uk/xfp/form/1339';
const API_URL =
  'https://portal.mansfield.gov.uk/mdcwhitespacewebservice/WhiteSpaceWS.asmx/GetCollectionByUPRNAndDatePlus';
/** The public key the council's own calendar script sends. */
const API_KEY = 'mDc-wN3-B0f-f4P';
const NAME = 'Mansfield';
const TIMEOUT_MS = 20_000;
const DAY_MS = 24 * 60 * 60 * 1000;

function attr(tag: string, name: string): string | null {
  const m = new RegExp(`\\b${name}\\s*=\\s*"([^"]*)"`, 'i').exec(tag);
  if (!m) return null;
  // The form writes JSON-bearing values with hex entities (&#x7B; for "{").
  return decodeHtmlText(m[1].replace(/&#x([0-9a-f]+);/gi, (_, h) => `&#${parseInt(h, 16)};`));
}

export interface MansfieldForm {
  /** Hidden and text inputs to send back. */
  fields: Record<string, string>;
  /** Name of the postcode text input. */
  postcodeField: string;
  /** Value of the "find address" callback button. */
  callback: string;
}

/** Read the form-builder form from the first page. Throws if it is missing. */
export function parseMansfieldForm(html: string): MansfieldForm {
  const start = html.search(/<form\b[^>]*form--form-builder/i);
  if (start < 0) throw new Error('Mansfield: collection form not found on page');
  const end = html.indexOf('</form>', start);
  const body = html.slice(start, end < 0 ? undefined : end);

  const fields: Record<string, string> = {};
  let postcodeField = '';
  for (const m of body.matchAll(/<input\b[^>]*>/gi)) {
    const name = attr(m[0], 'name');
    if (!name) continue;
    const type = (attr(m[0], 'type') ?? 'text').toLowerCase();
    if (type === 'submit' || type === 'button' || type === 'file') continue;
    if ((type === 'checkbox' || type === 'radio') && !/\bchecked\b/i.test(m[0])) continue;
    fields[name] = attr(m[0], 'value') ?? '';
    if (type === 'text' && !postcodeField) postcodeField = name;
  }
  let callback = '';
  for (const b of body.matchAll(/<button\b[^>]*>/gi)) {
    if (attr(b[0], 'name') === 'callback') {
      callback = attr(b[0], 'value') ?? '';
      break;
    }
  }
  if (!postcodeField || !callback || !fields.__token) {
    throw new Error('Mansfield: collection form is incomplete');
  }
  return { fields, postcodeField, callback };
}

/** Addresses from the page the address search returns. */
export function parseMansfieldAddresses(html: string, postcode: string): BinAddress[] {
  const start = html.search(/<form\b[^>]*form--form-builder/i);
  if (start < 0) throw new Error('Mansfield: unexpected address search page');
  const select = /<select\b[^>]*>([\s\S]*?)<\/select>/i.exec(html.slice(start));
  if (!select) return [];
  const tail = new RegExp(`,?\\s*${postcode.replace(/\s+/g, '\\s*')}\\s*$`, 'i');
  const seen = new Set<string>();
  const out: BinAddress[] = [];
  for (const o of select[1].matchAll(/<option\b([^>]*)>([\s\S]*?)<\/option>/gi)) {
    const uprn = (attr(o[1], 'value') ?? '').trim();
    if (!/^\d{5,}$/.test(uprn) || seen.has(uprn)) continue;
    const display = decodeHtmlText(o[2]).replace(tail, '').trim();
    if (!display) continue;
    seen.add(uprn);
    out.push({ uprn, display, postcode });
  }
  return out;
}

function binType(service: string): BinCollection['bin_type'] {
  if (/glass/i.test(service)) return 'glass';
  if (/garden/i.test(service)) return 'garden';
  if (/food/i.test(service)) return 'food';
  if (/recycl/i.test(service)) return 'recycling';
  if (/general|residual|refuse|domestic/i.test(service)) return 'general';
  return 'other';
}

const COLOURS: Partial<Record<BinCollection['bin_type'], string>> = {
  general: 'green',
  recycling: 'blue',
  garden: 'brown',
};

interface MansfieldCollection {
  Service?: string;
  Date?: string;
}

/** Upcoming collections from the web service answer (London time). */
export function parseMansfieldCollections(data: unknown, now: Date = new Date()): BinCollection[] {
  const list = (data as { Collections?: unknown } | null)?.Collections;
  if (list === null) return [];
  if (!Array.isArray(list)) throw new Error('Mansfield: unexpected collections response');
  const today = londonToday(now);
  const out: BinCollection[] = [];
  for (const c of list as MansfieldCollection[]) {
    const date = c.Date ? parseUkDate(c.Date.split(' ')[0]) : null;
    if (!date || date < today) continue;
    const service = (c.Service ?? '').trim();
    const type = binType(service);
    out.push({
      bin_type: type,
      date,
      colour: COLOURS[type] ?? 'unknown',
      frequency: type === 'general' || type === 'recycling' || type === 'garden' ? 'fortnightly' : 'unknown',
      notes: service.replace(/\s+Collection Service$/i, '') || undefined,
    });
  }
  return dedupeCollections(out).sort((a, b) => a.date.localeCompare(b.date));
}

/** A tiny cookie-carrying client for one form session. */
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
    const h: Record<string, string> = { 'User-Agent': BROWSER_UA, ...extra };
    if (this.cookies.size) h.Cookie = [...this.cookies].map(([k, v]) => `${k}=${v}`).join('; ');
    return h;
  }

  async send(url: string, init: RequestInit = {}, hops = 0): Promise<string> {
    let res: Response | null;
    try {
      res = await fetch(url, { ...init, redirect: 'manual', signal: AbortSignal.timeout(TIMEOUT_MS) });
    } catch {
      res = null;
    }
    const text = res ? await res.text() : null;
    assertNotBlocked(res, text, NAME);
    this.remember(res!);
    if (res!.status >= 300 && res!.status < 400 && hops < 5) {
      const next = new URL(res!.headers.get('location') || url, url).toString();
      return this.send(next, { method: 'GET', headers: this.headers({ Referer: FORM_URL }) }, hops + 1);
    }
    if (!res!.ok) throw new Error(`${NAME} HTTP ${res!.status} (${redactUrl(url)})`);
    return text ?? '';
  }

  get(): Promise<string> {
    return this.send(FORM_URL, { headers: this.headers() });
  }

  post(form: Record<string, string>): Promise<string> {
    return this.send(FORM_URL, {
      method: 'POST',
      headers: this.headers({ 'Content-Type': 'application/x-www-form-urlencoded', Referer: FORM_URL }),
      body: new URLSearchParams(form).toString(),
    });
  }
}

export const mansfieldAdapter: BinAdapter = {
  async lookupAddresses(rawPostcode: string): Promise<BinAddress[]> {
    const postcode = normalisePostcode(rawPostcode);
    const session = new FormSession();
    const form = parseMansfieldForm(await session.get());
    const html = await session.post({
      ...form.fields,
      [form.postcodeField]: postcode,
      callback: form.callback,
    });
    return parseMansfieldAddresses(html, postcode);
  },

  async getCollections(address: BinAddress): Promise<BinCollection[]> {
    if (!/^\d+$/.test(address.uprn)) throw new Error('Mansfield: invalid UPRN');
    const now = new Date();
    const from = londonToday(now);
    const to = londonToday(new Date(now.getTime() + 364 * DAY_MS));
    const url =
      `${API_URL}?apiKey=${encodeURIComponent(API_KEY)}&UPRN=${address.uprn}` +
      `&ColFromDate=${from}&ColToDate=${to}`;
    const res = await safeFetch(url, { tag: NAME, headers: { Accept: 'application/json' } });
    if (!res) throw new Error(`${NAME}: waste service did not answer (${redactUrl(url)})`);
    if (!res.ok) throw new Error(`${NAME} waste service HTTP ${res.status} (${redactUrl(url)})`);
    let data: unknown;
    try {
      data = await res.json();
    } catch {
      throw new Error('Mansfield: waste service response was not JSON');
    }
    return parseMansfieldCollections(data, now);
  },
};
