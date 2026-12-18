/**
 * Gosport Borough Council bin day adapter.
 * GSS: E07000088
 *
 * www.gosport.gov.uk/refuserecyclingdays embeds a GOSS iCM form
 * (QUERYWARDSCOLLECTIONSWS). It is a plain server-rendered multi-page form,
 * so it runs over HTTP without a browser:
 *
 *   1. GET  /refuserecyclingdays → form action (processsubmission with a
 *      page session id, session id and nonce) plus the hidden fields.
 *   2. POST the form with POSTCODE set and the "Search" button
 *      (GETADDRESSES) → the same page again. Its state is embedded as
 *      base64 JSON in `QUERYWARDSCOLLECTIONSWSSerializedVariables`; the
 *      RSARRAY variable lists [reference, address label, ...] rows, the
 *      first being a "Select an address" placeholder.
 *   3. POST again with PROPERTY / REFNO / UPRN set to the chosen reference,
 *      the variables echoed back with SEARCHREF / SEARCHUPRN, and the "Next"
 *      button (FIELD9) → PAGE2, which reads "The <service> Collection Service
 *      is scheduled to be collected on DD/MM/YYYY" per upcoming collection.
 *
 * Each POST answers with a redirect back to the page; the redirect is
 * followed by hand so the session cookies come along. The form only moves
 * between pages and is never finished, so nothing is submitted to the
 * council. getCollections reruns steps 1–3 for the stored postcode and
 * checks the reference is still offered.
 */

import type { BinAdapter } from './base';
import type { BinAddress, BinCollection } from '../types';
import { assertNotBlocked, dedupeCollections, parseUkDate, redactUrl, safeFetch } from '../parsing';
import { decodeHtmlText, londonToday } from './_localgov-strict';
import { spacedPostcode } from './_renderform-lookup';

export const GOSPORT_GSS_CODE = 'E07000088';

const PAGE_URL = 'https://www.gosport.gov.uk/refuserecyclingdays';
const ORIGIN = 'https://www.gosport.gov.uk';
const FORM = 'QUERYWARDSCOLLECTIONSWS';
const NAME = 'Gosport';
const TAG = 'gosport';

type Variables = Record<string, { value?: unknown } & Record<string, unknown>>;

/** Minimal cookie jar for one form session. */
class Jar {
  private cookies = new Map<string, string>();

  take(res: Response) {
    const list = typeof res.headers.getSetCookie === 'function' ? res.headers.getSetCookie() : [];
    for (const c of list) {
      const [pair] = c.split(';');
      const eq = pair.indexOf('=');
      if (eq > 0) this.cookies.set(pair.slice(0, eq).trim(), pair.slice(eq + 1).trim());
    }
  }

  header(): Record<string, string> {
    return this.cookies.size ? { Cookie: [...this.cookies].map(([k, v]) => `${k}=${v}`).join('; ') } : {};
  }
}

export interface GosportForm {
  action: string;
  fields: Record<string, string>;
}

/** Action URL and named inputs of the bin-day form. Throws if the form is missing. */
export function readGosportForm(html: string): GosportForm {
  const start = html.search(new RegExp(`<form\\b[^>]*\\bid="${FORM}_FORM"`, 'i'));
  if (start < 0) throw new Error(`${NAME}: bin day form missing`);
  const tag = html.slice(start, html.indexOf('>', start) + 1);
  const rawAction = /\baction="([^"]+)"/i.exec(tag)?.[1];
  if (!rawAction) throw new Error(`${NAME}: bin day form has no action`);
  const action = new URL(rawAction.replace(/&amp;/g, '&'), ORIGIN).toString();
  const end = html.indexOf('</form>', start);
  const body = html.slice(start, end < 0 ? undefined : end);
  const fields: Record<string, string> = {};
  for (const m of body.matchAll(/<input\b[^>]*>/gi)) {
    const name = /\bname="([^"]*)"/i.exec(m[0])?.[1];
    if (!name || /\btype="(submit|button)"/i.test(m[0])) continue;
    fields[name] = decodeHtmlText(/\bvalue="([^"]*)"/i.exec(m[0])?.[1] ?? '');
  }
  if (!fields[`${FORM}_PAGESESSIONID`] || !fields[`${FORM}_NONCE`]) {
    throw new Error(`${NAME}: bin day form is missing its session fields`);
  }
  return { action, fields };
}

/** Decode the form's embedded state. Throws if it is missing or unreadable. */
export function readGosportVariables(html: string): Variables {
  const m = new RegExp(`${FORM}SerializedVariables\\s*=\\s*"([A-Za-z0-9+/=]*)"`).exec(html);
  if (!m) throw new Error(`${NAME}: form state missing`);
  try {
    return JSON.parse(Buffer.from(m[1], 'base64').toString('utf8')) as Variables;
  } catch {
    throw new Error(`${NAME}: form state unreadable`);
  }
}

/** Address rows from RSARRAY, skipping the placeholder row. */
export function parseGosportAddresses(vars: Variables, postcode: string): BinAddress[] {
  const rows = vars.RSARRAY?.value;
  if (rows === undefined || rows === null || rows === '') return [];
  if (!Array.isArray(rows)) throw new Error(`${NAME}: unexpected address list`);
  const seen = new Set<string>();
  const out: BinAddress[] = [];
  for (const row of rows) {
    if (!Array.isArray(row)) continue;
    const ref = String(row[0] ?? '').trim();
    const label = String(row[1] ?? '').replace(/\s+/g, ' ').trim().replace(/,\s*$/, '');
    if (!/^\d+$/.test(ref) || !label || seen.has(ref)) continue;
    seen.add(ref);
    out.push({ uprn: ref, display: label, postcode });
  }
  return out;
}

function binType(text: string): BinCollection['bin_type'] {
  if (/food/i.test(text)) return 'food';
  if (/garden/i.test(text)) return 'garden';
  if (/glass/i.test(text)) return 'glass';
  if (/recycl/i.test(text)) return 'recycling';
  if (/domestic|refuse|general|residual|rubbish/i.test(text)) return 'general';
  return 'other';
}

/** Bin colours as the council's own result panel styles them. */
function colour(type: BinCollection['bin_type']): string {
  switch (type) {
    case 'general': return 'black';
    case 'recycling': return 'green';
    default: return 'unknown';
  }
}

function frequency(dates: string[]): BinCollection['frequency'] {
  if (dates.length < 2) return 'unknown';
  const days = (Date.parse(dates[1]) - Date.parse(dates[0])) / 86_400_000;
  if (days >= 5 && days <= 9) return 'weekly';
  if (days >= 12 && days <= 17) return 'fortnightly';
  if (days >= 19 && days <= 23) return 'three-weekly';
  return 'unknown';
}

export function parseGosportCollections(html: string, now: Date = new Date()): BinCollection[] {
  const text = decodeHtmlText(html.replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>/gi, ' '));
  const re = /The ([A-Za-z][A-Za-z &]*?) Collection Service is scheduled to be collected on (\d{1,2}\/\d{1,2}\/\d{4})/g;
  const rows: Array<{ service: string; date: string }> = [];
  for (const m of text.matchAll(re)) {
    const date = parseUkDate(m[2]);
    if (date) rows.push({ service: m[1].trim(), date });
  }
  if (!rows.length) {
    if (/Upcoming collections/i.test(text)) return [];
    throw new Error(`${NAME}: unexpected bin day result page`);
  }
  const datesByType = new Map<BinCollection['bin_type'], string[]>();
  for (const r of rows) {
    const t = binType(r.service);
    const list = datesByType.get(t) ?? [];
    if (!list.includes(r.date)) list.push(r.date);
    datesByType.set(t, list);
  }
  const today = londonToday(now);
  const out: BinCollection[] = [];
  for (const r of rows) {
    if (r.date < today) continue;
    const t = binType(r.service);
    out.push({
      bin_type: t,
      date: r.date,
      colour: colour(t),
      frequency: frequency((datesByType.get(t) ?? []).sort()),
      dateSource: 'council',
      notes: `${r.service} collection`,
    });
  }
  return dedupeCollections(out).sort((a, b) => a.date.localeCompare(b.date) || a.bin_type.localeCompare(b.bin_type));
}

/** One form session: fetches with cookies, following redirects by hand. */
class FormSession {
  private jar = new Jar();

  async request(url: string, init: { method?: string; body?: string } = {}, strict = false): Promise<string> {
    let target = url;
    let method = init.method ?? 'GET';
    let body = init.body;
    for (let hop = 0; hop < 5; hop++) {
      const res = await safeFetch(target, {
        method,
        body,
        redirect: 'manual',
        headers: {
          ...(body ? { 'Content-Type': 'application/x-www-form-urlencoded' } : {}),
          Referer: PAGE_URL,
          ...this.jar.header(),
        },
        tag: TAG,
      });
      if (res) this.jar.take(res);
      const location = res?.headers.get('location');
      if (res && res.status >= 300 && res.status < 400 && location) {
        target = new URL(location, target).toString();
        method = 'GET';
        body = undefined;
        continue;
      }
      const text = res ? await res.text() : null;
      if (strict) assertNotBlocked(res, text, NAME);
      if (!res) throw new Error(`${NAME}: no answer from ${redactUrl(target)}`);
      if (!res.ok) throw new Error(`${NAME} HTTP ${res.status} (${redactUrl(target)})`);
      return text ?? '';
    }
    throw new Error(`${NAME}: too many redirects`);
  }
}

/** Steps 1 and 2: open the form and search the postcode. */
async function searchPostcode(session: FormSession, postcode: string, strict: boolean): Promise<string> {
  const first = readGosportForm(await session.request(PAGE_URL, {}, strict));
  const fields = {
    ...first.fields,
    [`${FORM}_PAGE1_POSTCODE`]: postcode,
    [`${FORM}_PAGE1_SEARCHADDRESS`]: 'YES',
    [`${FORM}_FORMACTION_NEXT`]: `${FORM}_PAGE1_GETADDRESSES`,
  };
  return session.request(first.action, { method: 'POST', body: new URLSearchParams(fields).toString() }, strict);
}

export const gosportAdapter: BinAdapter = {
  async lookupAddresses(rawPostcode: string): Promise<BinAddress[]> {
    const postcode = spacedPostcode(rawPostcode);
    const html = await searchPostcode(new FormSession(), postcode, true);
    return parseGosportAddresses(readGosportVariables(html), postcode);
  },

  async getCollections(address: BinAddress): Promise<BinCollection[]> {
    if (!/^\d+$/.test(address.uprn)) throw new Error(`${NAME}: invalid property reference`);
    const postcode = spacedPostcode(address.postcode ?? '');
    const session = new FormSession();
    const html = await searchPostcode(session, postcode, false);
    const vars = readGosportVariables(html);
    if (!parseGosportAddresses(vars, postcode).some((a) => a.uprn === address.uprn)) {
      throw new Error(`${NAME}: address is no longer offered for its postcode`);
    }
    const form = readGosportForm(html);
    const ref = address.uprn;
    for (const key of ['SEARCHREF', 'SEARCHUPRN']) {
      vars[key] = { ...(vars[key] ?? {}), value: ref };
    }
    const fields = {
      ...form.fields,
      [`${FORM}_VARIABLES`]: Buffer.from(JSON.stringify(vars), 'utf8').toString('base64'),
      [`${FORM}_PAGE1_PROPERTY`]: ref,
      [`${FORM}_PAGE1_REFNO`]: ref,
      [`${FORM}_PAGE1_UPRN`]: ref,
      [`${FORM}_PAGE1_SEARCHADDRESS`]: 'NO',
      [`${FORM}_FORMACTION_NEXT`]: `${FORM}_PAGE1_FIELD9`,
    };
    const result = await session.request(form.action, { method: 'POST', body: new URLSearchParams(fields).toString() });
    return parseGosportCollections(result);
  },
};
