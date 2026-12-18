/**
 * Borough of Broxbourne bin day adapter.
 * GSS: E07000095
 *
 * "When is my bin collection date?" on www.broxbourne.gov.uk/bin-collection-date
 * embeds a Jadu XFP form that posts to /xfp/form/205. It is server-rendered
 * and keeps its state in the session cookie, so each lookup runs its own
 * small cookie jar:
 *
 *   1. GET  /bin-collection-date → form-builder form: hidden __token/page
 *                                  inputs, a postcode text input and a
 *                                  "callback" (lookup) button
 *   2. POST /xfp/form/205 with the postcode and the callback value
 *                                → same form plus an address <select> whose
 *                                  option values are UPRNs (one extra option
 *                                  reads "My address was not found")
 *   3. POST again with the chosen UPRN and next=Next
 *                                → a "Collection Date | Service" table with
 *                                  dates like "Thu 24 Dec"; a blank date
 *                                  means the service isn't provided there
 *
 * Field names are opaque hashes, so they are read from each page. Only the
 * next date of each service is shown. Nothing is submitted: the results page
 * is reached with "Next" and the form is never completed.
 */

import { load } from 'cheerio';
import type { BinAdapter } from './base';
import type { BinAddress, BinCollection } from '../types';
import {
  BROWSER_UA,
  assertNotBlocked,
  dedupeCollections,
  normalisePostcode,
  parseNextWeekday,
  redactUrl,
} from '../parsing';
import { londonToday } from './_localgov-strict';

const PAGE_URL = 'https://www.broxbourne.gov.uk/bin-collection-date';
const FORM_URL = 'https://www.broxbourne.gov.uk/xfp/form/205';
const TAG = 'Broxbourne';
const TIMEOUT_MS = 20_000;

export interface BroxForm {
  fields: Record<string, string>;
  textField: string | null;
  selectField: string | null;
  options: Array<{ value: string; label: string }>;
  callback: string | null;
}

function clean(s: string): string {
  return s.replace(/ /g, ' ').replace(/\s+/g, ' ').trim();
}

/** Read the form-builder form. Throws when the page has none. */
export function parseBroxForm(html: string): BroxForm {
  const $ = load(html);
  const form = $('form[action*="/xfp/form/"]').first();
  if (!form.length) throw new Error(`${TAG} bins: form not found on page`);
  const fields: Record<string, string> = {};
  let textField: string | null = null;
  form.find('input[name]').each((_, el) => {
    const name = $(el).attr('name')!;
    const type = ($(el).attr('type') ?? 'text').toLowerCase();
    if (['submit', 'button', 'file', 'image', 'checkbox', 'radio'].includes(type)) return;
    fields[name] = $(el).attr('value') ?? '';
    if (type === 'text' && !textField) textField = name;
  });
  const select = form.find('select[name]').first();
  const options: BroxForm['options'] = [];
  select.find('option').each((_, el) => {
    options.push({ value: ($(el).attr('value') ?? '').trim(), label: clean($(el).text()) });
  });
  return {
    fields,
    textField,
    selectField: select.attr('name') ?? null,
    options,
    callback: form.find('button[name="callback"]').first().attr('value') ?? null,
  };
}

export function broxOptionsToAddresses(form: BroxForm, postcode: string): BinAddress[] {
  const tail = new RegExp(`,?\\s*${postcode.replace(/\s+/g, '\\s*')}\\s*$`, 'i');
  const seen = new Set<string>();
  const out: BinAddress[] = [];
  for (const o of form.options) {
    if (!/^\d{4,13}$/.test(o.value) || seen.has(o.value) || /not found/i.test(o.label)) continue;
    const display = o.label.replace(tail, '').trim();
    if (!display) continue;
    seen.add(o.value);
    out.push({ uprn: o.value, display, postcode });
  }
  return out;
}

function binTypeFor(service: string): BinCollection['bin_type'] {
  if (/food/i.test(service)) return 'food';
  if (/garden|green waste/i.test(service)) return 'garden';
  if (/recycl/i.test(service)) return 'recycling';
  if (/glass/i.test(service)) return 'glass';
  if (/domestic|refuse|rubbish|general|residual/i.test(service)) return 'general';
  return 'other';
}

/** The form doesn't name bin colours; only green waste bins are named on the council's pages. */
function colourFor(type: BinCollection['bin_type']): string {
  return type === 'garden' ? 'green' : 'unknown';
}

/** Parse the "Collection Date | Service" table, London today onward. */
export function parseBroxCollections(html: string, now: Date = new Date()): BinCollection[] {
  const $ = load(html);
  const table = $('table').filter((_, t) => /collection date/i.test($(t).text()) && /service/i.test($(t).text())).first();
  if (!table.length) throw new Error(`${TAG} bins: unexpected results page`);
  const today = londonToday(now);
  const out: BinCollection[] = [];
  table.find('tr').each((_, tr) => {
    const cells = $(tr).find('td');
    if (cells.length < 2) return;
    const raw = clean(cells.eq(0).text());
    const service = clean(cells.eq(1).text());
    if (!raw || !service || /collection date/i.test(raw)) return;
    const date = parseNextWeekday(raw, now);
    if (!date || date < today) return;
    const bin_type = binTypeFor(service);
    out.push({
      bin_type,
      date,
      colour: colourFor(bin_type),
      frequency: 'unknown',
      dateSource: 'council',
      notes: service,
    });
  });
  return dedupeCollections(out).sort((a, b) => a.date.localeCompare(b.date));
}

/** A tiny cookie-carrying client for one form session. */
class BroxSession {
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

  private async send(url: string, init: RequestInit, hops = 0): Promise<string> {
    let res: Response | null = null;
    try {
      res = await fetch(url, { ...init, redirect: 'manual', signal: AbortSignal.timeout(TIMEOUT_MS) });
    } catch {
      res = null;
    }
    const isRedirect = !!res && res.status >= 300 && res.status < 400;
    const body = res && !isRedirect ? await res.text() : null;
    assertNotBlocked(res, body, TAG);
    this.remember(res!);
    if (isRedirect) {
      if (hops >= 5) throw new Error(`${TAG} bins: too many redirects`);
      await res!.body?.cancel();
      const next = new URL(res!.headers.get('location') || url, url).toString();
      return this.send(next, { method: 'GET', headers: this.headers({ Referer: PAGE_URL }) }, hops + 1);
    }
    if (!res!.ok || body === null) throw new Error(`${TAG} bins HTTP ${res!.status} (${redactUrl(url)})`);
    return body;
  }

  async start(): Promise<BroxForm> {
    return parseBroxForm(await this.send(PAGE_URL, { headers: this.headers() }));
  }

  async post(fields: Record<string, string>): Promise<string> {
    return this.send(FORM_URL, {
      method: 'POST',
      headers: this.headers({ 'Content-Type': 'application/x-www-form-urlencoded', Referer: PAGE_URL }),
      body: new URLSearchParams(fields).toString(),
    });
  }
}

async function searchPostcode(session: BroxSession, postcode: string): Promise<BroxForm> {
  const start = await session.start();
  if (!start.textField || !start.callback) throw new Error(`${TAG} bins: postcode field not found`);
  return parseBroxForm(await session.post({ ...start.fields, [start.textField]: postcode, callback: start.callback }));
}

export const broxbourneAdapter: BinAdapter = {
  async lookupAddresses(postcode: string): Promise<BinAddress[]> {
    const pc = normalisePostcode(postcode);
    const page = await searchPostcode(new BroxSession(), pc);
    if (!page.selectField) return [];
    return broxOptionsToAddresses(page, pc);
  },

  async getCollections(address: BinAddress): Promise<BinCollection[]> {
    const pc = normalisePostcode(address.postcode);
    const session = new BroxSession();
    const page = await searchPostcode(session, pc);
    if (!page.selectField || !page.options.some(o => o.value === address.uprn)) {
      throw new Error(`${TAG} bins: address is no longer offered for its postcode`);
    }
    const html = await session.post({ ...page.fields, [page.selectField]: address.uprn, next: 'Next' });
    return parseBroxCollections(html);
  },
};
