/**
 * Welwyn Hatfield Borough Council bin day adapter.
 * GSS: E07000241
 *
 * "Check your bin collection day" is a Jadu XFP form at
 * www.welhat.gov.uk/xfp/form/214. It is server-rendered and keeps its state in
 * the session cookie, so each lookup runs its own small cookie jar:
 *
 *   1. GET  /xfp/form/214  → hidden __token/page inputs, a postcode text input
 *                            and a "callback" (Lookup) button
 *   2. POST the page with the postcode and the callback value
 *                          → same page plus an address <select> whose option
 *                            values are UPRNs
 *   3. POST again with the chosen UPRN and next=Next
 *                          → a two-column table: Service | Next collection
 *                            ("Friday 18 December 2026")
 *
 * Field names are opaque hashes, so they are read from each page. The form
 * only shows the next date for each service. Nothing is submitted: the
 * results page is the form's last page and has no submit step.
 */

import { load } from 'cheerio';
import type { BinAdapter } from './base';
import type { BinAddress, BinCollection } from '../types';
import {
  BROWSER_UA,
  assertNotBlocked,
  dedupeCollections,
  normalisePostcode,
  parseUkDate,
  redactUrl,
} from '../parsing';
import { londonToday } from './_localgov-strict';

const GSS_CODE = 'E07000241';
const FORM_URL = 'https://www.welhat.gov.uk/xfp/form/214';
const TAG = 'Welwyn Hatfield';
const TIMEOUT_MS = 20_000;

export interface WhFormPage {
  fields: Record<string, string>;
  textField: string | null;
  selectField: string | null;
  options: Array<{ value: string; label: string }>;
  callback: string | null;
  html: string;
}

/** Read the form-builder form from an XFP page. Throws when it is missing. */
export function parseWhForm(html: string): WhFormPage {
  const $ = load(html);
  const form = $('form.form--form-builder').first();
  if (!form.length) throw new Error(`${TAG} bins: form not found on page`);
  const fields: Record<string, string> = {};
  let textField: string | null = null;
  form.find('input[name]').each((_, el) => {
    const name = $(el).attr('name')!;
    const type = ($(el).attr('type') ?? 'text').toLowerCase();
    if (['submit', 'button', 'file', 'image'].includes(type)) return;
    if ((type === 'checkbox' || type === 'radio') && $(el).attr('checked') === undefined) return;
    fields[name] = $(el).attr('value') ?? '';
    if (type === 'text' && !textField) textField = name;
  });
  const select = form.find('select[name]').first();
  const options: WhFormPage['options'] = [];
  select.find('option').each((_, el) => {
    options.push({ value: ($(el).attr('value') ?? '').trim(), label: $(el).text().replace(/\s+/g, ' ').trim() });
  });
  const callback = form.find('button[name="callback"]').first().attr('value') ?? null;
  return {
    fields,
    textField,
    selectField: select.attr('name') ?? null,
    options,
    callback,
    html,
  };
}

export function whOptionsToAddresses(page: WhFormPage, postcode: string): BinAddress[] {
  const tail = new RegExp(`,?\\s*${postcode.replace(/\s+/g, '\\s*')}\\s*$`, 'i');
  const seen = new Set<string>();
  const out: BinAddress[] = [];
  for (const o of page.options) {
    if (!/^\d{5,12}$/.test(o.value) || seen.has(o.value)) continue;
    const display = o.label.replace(tail, '').trim();
    if (!display) continue;
    seen.add(o.value);
    out.push({ uprn: o.value, display, postcode });
  }
  return out;
}

function binTypeFor(service: string): BinCollection['bin_type'] {
  if (/food/i.test(service)) return 'food';
  if (/garden/i.test(service)) return 'garden';
  if (/recycl/i.test(service)) return 'recycling';
  if (/glass/i.test(service)) return 'glass';
  if (/domestic|refuse|rubbish|general|residual/i.test(service)) return 'general';
  return 'other';
}

function colourFor(type: BinCollection['bin_type'], service: string): string {
  if (/sack/i.test(service)) return 'black';
  switch (type) {
    case 'general': return 'black';
    case 'recycling': return 'blue';
    case 'garden': return 'brown';
    case 'food': return 'green';
    default: return 'unknown';
  }
}

/** Parse the "Service | Next collection" table into upcoming collections. */
export function parseWhCollections(html: string, now: Date = new Date()): BinCollection[] {
  const $ = load(html);
  const table = $('table').filter((_, t) => /next collection/i.test($(t).find('th').text())).first();
  if (!table.length) {
    if (/no (?:scheduled )?collections/i.test($('form.form--form-builder').text())) return [];
    throw new Error(`${TAG} bins: unexpected results page`);
  }
  const today = londonToday(now);
  const out: BinCollection[] = [];
  table.find('tbody tr').each((_, tr) => {
    const cells = $(tr).find('td');
    if (cells.length < 2) return;
    const service = cells.eq(0).text().replace(/\s+/g, ' ').trim();
    const raw = cells.eq(1).text().replace(/\s+/g, ' ').trim();
    const date = parseUkDate(raw.replace(/^[A-Za-z]+,?\s+/, ''), now);
    if (!service || !date || date < today) return;
    const bin_type = binTypeFor(service);
    out.push({
      bin_type,
      date,
      colour: colourFor(bin_type, service),
      frequency: bin_type === 'food' ? 'weekly' : 'fortnightly',
      notes: service.replace(/\s+Collection Service$/i, ''),
    });
  });
  return dedupeCollections(out).sort((a, b) => a.date.localeCompare(b.date));
}

/** A tiny cookie-carrying client for one form session. */
class WhSession {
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

  /** Fetch and return the page body; `guard` applies the blocked-lookup check. */
  async send(url: string, init: RequestInit, guard: boolean, hops = 0): Promise<string> {
    let res: Response | null = null;
    try {
      res = await fetch(url, { ...init, redirect: 'manual', signal: AbortSignal.timeout(TIMEOUT_MS) });
    } catch {
      res = null;
    }
    const body = res && !(res.status >= 300 && res.status < 400) ? await res.text() : null;
    if (guard || !res) assertNotBlocked(res, body, TAG);
    this.remember(res!);
    if (res!.status >= 300 && res!.status < 400 && hops < 5) {
      await res!.body?.cancel();
      const next = new URL(res!.headers.get('location') || url, url).toString();
      return this.send(next, { method: 'GET', headers: this.headers({ Referer: FORM_URL }) }, guard, hops + 1);
    }
    if (!res!.ok || body === null) throw new Error(`${TAG} bins HTTP ${res!.status} (${redactUrl(url)})`);
    return body;
  }

  async start(guard: boolean): Promise<WhFormPage> {
    return parseWhForm(await this.send(FORM_URL, { headers: this.headers() }, guard));
  }

  async post(form: Record<string, string>, guard: boolean): Promise<string> {
    return this.send(FORM_URL, {
      method: 'POST',
      headers: this.headers({ 'Content-Type': 'application/x-www-form-urlencoded', Referer: FORM_URL }),
      body: new URLSearchParams(form).toString(),
    }, guard);
  }
}

async function searchPostcode(session: WhSession, postcode: string, guard: boolean): Promise<WhFormPage> {
  const start = await session.start(guard);
  if (!start.textField || !start.callback) throw new Error(`${TAG} bins: postcode field not found`);
  const html = await session.post({ ...start.fields, [start.textField]: postcode, callback: start.callback }, guard);
  return parseWhForm(html);
}

export const welwynHatfieldAdapter: BinAdapter = {
  async lookupAddresses(rawPostcode: string): Promise<BinAddress[]> {
    const postcode = normalisePostcode(rawPostcode);
    const page = await searchPostcode(new WhSession(), postcode, true);
    if (!page.selectField) {
      // No select means the form rejected the postcode or found no matches.
      if (/no addresses|not (?:a )?valid|could not find|not found/i.test(page.html)) return [];
      if (page.textField) return [];
      throw new Error(`${TAG} bins: unexpected address page`);
    }
    return whOptionsToAddresses(page, postcode);
  },

  async getCollections(address: BinAddress): Promise<BinCollection[]> {
    const postcode = normalisePostcode(address.postcode);
    const session = new WhSession();
    const page = await searchPostcode(session, postcode, false);
    if (!page.selectField || !page.options.some(o => o.value === address.uprn)) {
      throw new Error(`${TAG} bins: property not offered for its postcode`);
    }
    const html = await session.post({ ...page.fields, [page.selectField]: address.uprn, next: 'Next' }, false);
    return parseWhCollections(html);
  },
};

export { GSS_CODE as WELWYN_HATFIELD_GSS_CODE };
