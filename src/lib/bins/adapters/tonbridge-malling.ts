/**
 * Tonbridge and Malling Borough Council bin day adapter.
 * GSS: E07000115
 *
 * "What are my next waste collection dates?" is a Jadu XFP form at
 * www.tmbc.gov.uk/xfp/form/167. It is a server-rendered, multi-page form whose
 * state lives in the session cookie, so each lookup runs its own small jar:
 *
 *   1. GET  /xfp/form/167          → page 1: hidden __token/page/… inputs, a
 *                                    postcode text input and a "callback"
 *                                    (Find address) button
 *   2. POST the page with the postcode and the callback button
 *                                  → same page with a <select> of addresses,
 *                                    option values are UPRNs ("0" means none)
 *   3. POST again with the chosen UPRN and next=Next
 *                                  → <table class="waste-collections-table">
 *                                    rows: "Mon 21 December" | <p>Service</p>…
 *
 * Field names are opaque hashes, so they are read from each page rather than
 * hard-coded. Dates carry no year; parseUkDate places them relative to today.
 */

import type { BinAdapter } from './base';
import { localLookup } from '../local';
import { plannedAdapter } from '../factories/planned';
import { publicForm } from './_public-form';
import type { BinAddress, BinCollection } from '../types';
import { BROWSER_UA, normalisePostcode, parseUkDate, redactUrl } from '../parsing';
import { decodeHtmlText, londonToday } from './_localgov-strict';

const GSS_CODE = 'E07000115';
const FORM_URL = 'https://www.tmbc.gov.uk/xfp/form/167';
const TIMEOUT_MS = 25_000;

export interface XfpPage {
  /** Hidden and text inputs to send back, in page order. */
  fields: Record<string, string>;
  /** Name of the first text input (the postcode box). */
  textField: string | null;
  /** Name and options of the address select, if shown. */
  selectField: string | null;
  options: Array<{ value: string; label: string }>;
  /** Value of the "callback" (find address) button. */
  callback: string | null;
  /** The form markup itself. */
  body: string;
}

function attr(tag: string, name: string): string | null {
  const m = new RegExp(`\\b${name}\\s*=\\s*"([^"]*)"`, 'i').exec(tag);
  return m ? decodeHtmlText(m[1]) : null;
}

/** Read the form-builder form out of an XFP page. Throws if it is missing. */
export function parseXfpPage(html: string): XfpPage {
  const start = html.search(/<form[^>]*form--form-builder/i);
  if (start < 0) throw new Error('Tonbridge and Malling bins: form not found on page');
  const end = html.indexOf('</form>', start);
  const body = end > 0 ? html.slice(start, end) : html.slice(start);

  const fields: Record<string, string> = {};
  let textField: string | null = null;
  for (const m of body.matchAll(/<input\b[^>]*>/gi)) {
    const tag = m[0];
    const name = attr(tag, 'name');
    if (!name) continue;
    const type = (attr(tag, 'type') ?? 'text').toLowerCase();
    if (type === 'submit' || type === 'button' || type === 'file') continue;
    if ((type === 'checkbox' || type === 'radio') && !/\bchecked\b/i.test(tag)) continue;
    fields[name] = attr(tag, 'value') ?? '';
    if (type === 'text' && !textField) textField = name;
  }

  let selectField: string | null = null;
  const options: XfpPage['options'] = [];
  const select = /<select\b([^>]*)>([\s\S]*?)<\/select>/i.exec(body);
  if (select) {
    selectField = attr(select[1], 'name');
    for (const o of select[2].matchAll(/<option\b([^>]*)>([\s\S]*?)<\/option>/gi)) {
      options.push({ value: attr(o[1], 'value') ?? '', label: decodeHtmlText(o[2]) });
    }
  }

  let callback: string | null = null;
  for (const b of body.matchAll(/<button\b[^>]*>/gi)) {
    if (attr(b[0], 'name') === 'callback') {
      callback = attr(b[0], 'value');
      break;
    }
  }
  return { fields, textField, selectField, options, callback, body };
}

/** The real addresses offered by the address select. */
export function optionsToAddresses(page: XfpPage, postcode: string): BinAddress[] {
  const tail = new RegExp(`,?\\s*${postcode.replace(/\s+/g, '\\s*')}\\s*$`, 'i');
  const seen = new Set<string>();
  const out: BinAddress[] = [];
  for (const o of page.options) {
    if (!/^\d{5,}$/.test(o.value) || seen.has(o.value)) continue;
    const display = o.label.replace(tail, '').trim();
    if (!display) continue;
    seen.add(o.value);
    out.push({ uprn: o.value, display, postcode });
  }
  return out;
}

function binTypeFor(name: string): BinCollection['bin_type'] {
  if (/food/i.test(name)) return 'food';
  if (/garden/i.test(name)) return 'garden';
  if (/recycl|paper|card/i.test(name)) return 'recycling';
  if (/glass/i.test(name)) return 'glass';
  if (/domestic|refuse|rubbish|general|residual/i.test(name)) return 'general';
  return 'other';
}

/** Stream names lead with the container colour ("Green recycling"). */
function colourFor(name: string): string {
  const m = /\b(black|green|brown|blue|grey|purple)\b/i.exec(name);
  return m ? m[1].toLowerCase() : 'unknown';
}

/** Parse the collections table into upcoming collections (London time). */
export function parseCollectionsTable(html: string, now: Date = new Date()): BinCollection[] {
  const table = /<table[^>]*waste-collections-table[^>]*>([\s\S]*?)<\/table>/i.exec(html);
  if (!table) {
    if (/no collections scheduled/i.test(html)) return [];
    throw new Error('Tonbridge and Malling bins: unexpected results page');
  }
  const today = londonToday(now);
  const seen = new Set<string>();
  const out: BinCollection[] = [];
  for (const row of table[1].matchAll(/<tr\b[^>]*>([\s\S]*?)<\/tr>/gi)) {
    const cells = [...row[1].matchAll(/<td\b[^>]*>([\s\S]*?)<\/td>/gi)].map(c => c[1]);
    if (cells.length < 2) continue;
    const date = parseUkDate(decodeHtmlText(cells[0]).replace(/^Next collection date *: */i,''), now);
    if (!date || date < today) continue;
    const collections = /<div[^>]*class="collections"[^>]*>([\s\S]*?)<\/div>/i.exec(cells[1])?.[1] ?? cells[1];
    for (const p of collections.matchAll(/<p\b[^>]*>([\s\S]*?)<\/p>/gi)) {
      const name = decodeHtmlText(p[1]);
      if (!name || seen.has(`${date}:${name}`)) continue;
      seen.add(`${date}:${name}`);
      const bin_type = binTypeFor(name);
      out.push({
        bin_type,
        date,
        colour: colourFor(name),
        frequency: 'unknown', dateSource: 'council',
        notes: name,
      });
    }
  }
  return out.sort((a, b) => a.date.localeCompare(b.date));
}

/** A tiny cookie-carrying client for one form session. */
class XfpSession {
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
    let res: Response;
    try {
      res = await fetch(url, { ...init, redirect: 'manual', signal: AbortSignal.timeout(TIMEOUT_MS) });
    } catch {
      throw new Error(`Tonbridge and Malling bins unreachable (${redactUrl(url)})`);
    }
    this.remember(res);
    if (res.status >= 300 && res.status < 400 && hops < 5) {
      const next = new URL(res.headers.get('location') || url, url).toString();
      return this.send(next, { method: 'GET', headers: this.headers({ Referer: FORM_URL }) }, hops + 1);
    }
    if (!res.ok) throw new Error(`Tonbridge and Malling bins HTTP ${res.status} (${redactUrl(url)})`);
    return res.text();
  }

  async get(): Promise<XfpPage> {
    return parseXfpPage(await this.send(FORM_URL, { headers: this.headers() }));
  }

  async post(form: Record<string, string>): Promise<string> {
    return this.send(FORM_URL, {
      method: 'POST',
      headers: this.headers({ 'Content-Type': 'application/x-www-form-urlencoded', Referer: FORM_URL }),
      body: new URLSearchParams(form).toString(),
    });
  }
}

/** Steps 1–2: open the form and search for the postcode. */
async function searchPostcode(session: XfpSession, postcode: string): Promise<XfpPage> {
  const first = await session.get();
  if (!first.textField || first.callback == null) {
    throw new Error('Tonbridge and Malling bins: postcode search not found on form');
  }
  const page = parseXfpPage(await session.post({
    ...first.fields,
    [first.textField]: postcode,
    callback: first.callback,
  }));
  if (!page.selectField) throw new Error('Tonbridge and Malling bins: no address list after search');
  return page;
}

const sessionAdapter: BinAdapter = {
  async lookupAddresses(rawPostcode: string): Promise<BinAddress[]> {
    const postcode = normalisePostcode(rawPostcode);
    const page = await searchPostcode(new XfpSession(), postcode);
    return optionsToAddresses(page, postcode);
  },

  async getCollections(address: BinAddress): Promise<BinCollection[]> {
    const uprn = String(address.uprn).trim();
    if (!/^\d+$/.test(uprn)) throw new Error('Tonbridge and Malling bins: invalid UPRN');
    const postcode = normalisePostcode(address.postcode);
    const session = new XfpSession();
    const page = await searchPostcode(session, postcode);
    if (!page.options.some(o => o.value === uprn)) {
      throw new Error('Tonbridge and Malling bins: address no longer listed for its postcode');
    }
    const html = await session.post({
      ...page.fields,
      [page.selectField as string]: uprn,
      next: 'Next',
    });
    return parseCollectionsTable(html);
  },
};

export { GSS_CODE as TONBRIDGE_MALLING_GSS_CODE };

// Keep one local browser session through selection and results.
async function browserForm(raw:string,id?:string) {
  const postcode=normalisePostcode(raw);
  return publicForm(FORM_URL,async page=>{
    const form='form.form--form-builder ';
    await page.type(form+'input[type=text]',postcode);
    await page.focus(form+'[name=callback]');
    await Promise.all([page.waitForNavigation({waitUntil:'domcontentloaded'}),page.keyboard.press('Enter')]);
    const offers=optionsToAddresses(parseXfpPage(await page.content()),postcode);
    const chosen=offers.find(o=>o.uprn===id);
    if (!chosen) return {offers,selection:null};
    const selected=await page.select(form+'select',chosen.uprn);
    if (selected[0]!==chosen.uprn) throw new Error('Address no longer offered');
    await page.focus(form+'[name=next]');
    await Promise.all([page.waitForNavigation({waitUntil:'domcontentloaded'}),page.keyboard.press('Enter')]);
    return {offers,selection:{address:chosen.display,collections:parseCollectionsTable(await page.content())}};
  });
}

const browserAdapter:BinAdapter={
  async lookupAddresses(pc){return (await browserForm(pc)).offers;},
  async lookupSelection(pc,id){return (await browserForm(pc,id)).selection;},
  async getCollections({postcode,uprn}){return (await browserForm(postcode,uprn)).selection?.collections??[];},
};

// Vercel connections reset before the form loads. Do not repeat per visitor.
export const tonbridgeMallingAdapter:BinAdapter=localLookup()?browserAdapter:
  process.env.VERCEL==='1'?plannedAdapter(GSS_CODE,'Hosted connection reset'):sessionAdapter;
