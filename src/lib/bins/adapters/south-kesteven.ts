/**
 * South Kesteven District Council bin day adapter.
 * GSS: E07000141
 *
 * The council's "bin day" page links to a self-service form builder on
 * selfservice.southkesteven.gov.uk (an ASP.NET MVC "RenderForm" app):
 *
 *   lookupAddresses
 *     POST /core/addresslookup  query=<postcode>&searchNlpg=False&classification=
 *       → JSON object { "U<uprn>": "<address>", ... } ({} when none)
 *
 *   getCollections
 *     1. GET  /renderform?t=213&k=<form key>  → antiforgery cookie, form GUID
 *        and hidden fields of form#edit-item
 *     2. POST /renderform/Form  (those fields + FF5265=U<uprn>, Trigger=submit)
 *        → an HTML fragment headed "Your Collections" with one
 *          `<tr class='Alloy-table-row'>` per collection:
 *          "<Weekday> 18 December, 2026" | "<bin name>"
 *
 * An address with no rounds (e.g. a business) gets the heading and no rows.
 */

import type { BinAdapter } from './base';
import type { BinAddress, BinCollection } from '../types';
import {
  assertNotBlocked,
  dedupeCollections,
  normalisePostcode,
  parseUkDate,
  redactUrl,
  safeFetch,
} from '../parsing';
import { decodeHtmlText, londonToday } from './_localgov-strict';

export const SOUTH_KESTEVEN_GSS_CODE = 'E07000141';
const BASE = 'https://selfservice.southkesteven.gov.uk';
const FORM_URL = `${BASE}/renderform?t=213&k=2074C945A63DDC0D18F1EB74DA230AC3122958B1`;
const LOOKUP_URL = `${BASE}/core/addresslookup`;
const SUBMIT_URL = `${BASE}/renderform/Form`;
const ADDRESS_FIELD = 'FF5265';
const TAG = 'south-kesteven';
const NAME = 'South Kesteven';

// ── Parsing (exported for tests) ──────────────────────────────────────────────

export function parseSouthKestevenAddresses(body: unknown, postcode: string): BinAddress[] {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    throw new Error('South Kesteven: unexpected address lookup response');
  }
  const out: BinAddress[] = [];
  for (const [key, label] of Object.entries(body as Record<string, unknown>)) {
    const m = /^U(\d+)$/.exec(key);
    if (!m || typeof label !== 'string' || !label.trim()) continue;
    out.push({ uprn: m[1], display: label.trim(), postcode });
  }
  return out;
}

/** Hidden and text inputs of form#edit-item, by name. */
export function readSouthKestevenForm(html: string): Record<string, string> {
  const start = html.search(/<form\b[^>]*\bid="edit-item"/i);
  if (start < 0) throw new Error('South Kesteven: collection form missing');
  const end = html.indexOf('</form>', start);
  const form = html.slice(start, end < 0 ? undefined : end);
  const fields: Record<string, string> = {};
  for (const m of form.matchAll(/<input\b[^>]*>/gi)) {
    const tag = m[0];
    const name = /\bname="([^"]*)"/i.exec(tag)?.[1];
    if (!name) continue;
    const value = /\bvalue="([^"]*)"/i.exec(tag)?.[1] ?? '';
    fields[name] = decodeHtmlText(value);
  }
  if (!fields.__RequestVerificationToken || !fields.FormGuid) {
    throw new Error('South Kesteven: collection form is missing its tokens');
  }
  return fields;
}

function binType(name: string): BinCollection['bin_type'] {
  if (/food|caddy/i.test(name)) return 'food';
  if (/green|garden/i.test(name)) return 'garden';
  if (/glass/i.test(name)) return 'glass';
  if (/pap|paper|card|recycl/i.test(name)) return 'recycling';
  if (/refuse|rubbish|general|black/i.test(name)) return 'general';
  return 'other';
}

// Wheelie-bin streets: black (refuse), silver (recycling), purple lid (paper
// and card), green (garden). Sack streets get sacks in the same streams.
function colour(name: string, type: BinCollection['bin_type']): string {
  if (/sack/i.test(name)) return type === 'general' ? 'black' : 'clear';
  if (/pap|paper|card/i.test(name)) return 'purple';
  switch (type) {
    case 'general': return 'black';
    case 'recycling': return 'silver';
    case 'garden': return 'green';
    case 'food': return 'grey';
    default: return 'unknown';
  }
}

function tidyName(name: string): string {
  if (/^GREEN$/i.test(name)) return 'Green bin (garden waste)';
  return name.replace(/^Pap\b/i, 'Paper');
}

export function parseSouthKestevenCollections(html: string, now: Date = new Date()): BinCollection[] {
  if (!/Your Collections/i.test(html)) {
    throw new Error('South Kesteven: unexpected collections page');
  }
  const today = londonToday(now);
  const out: BinCollection[] = [];
  for (const row of html.matchAll(/<tr\b[^>]*Alloy-table-row[^>]*>([\s\S]*?)<\/tr>/gi)) {
    const cells = [...row[1].matchAll(/<td\b[^>]*>([\s\S]*?)<\/td>/gi)].map(c => decodeHtmlText(c[1]));
    if (cells.length < 2) continue;
    const date = parseUkDate(cells[0].replace(',', ''));
    const name = cells[1];
    if (!date || !name || date < today) continue;
    const type = binType(name);
    out.push({
      bin_type: type,
      date,
      colour: colour(name, type),
      frequency: type === 'food' ? 'weekly' : 'unknown',
      notes: tidyName(name),
    });
  }
  return dedupeCollections(out).sort((a, b) => a.date.localeCompare(b.date));
}

// ── HTTP ──────────────────────────────────────────────────────────────────────

/** Minimal cookie jar: the form POST needs the antiforgery and session cookies. */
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

async function postForm(url: string, form: Record<string, string>, jar?: Jar): Promise<{ res: Response | null; body: string | null }> {
  const res = await safeFetch(url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded',
      'X-Requested-With': 'XMLHttpRequest',
      Referer: FORM_URL,
      ...(jar?.header() ?? {}),
    },
    body: new URLSearchParams(form).toString(),
    tag: TAG,
  });
  if (res && jar) jar.take(res);
  return { res, body: res ? await res.text() : null };
}

export const southKestevenAdapter: BinAdapter = {
  async lookupAddresses(rawPostcode: string): Promise<BinAddress[]> {
    const postcode = normalisePostcode(rawPostcode);
    const { res, body } = await postForm(LOOKUP_URL, {
      query: postcode,
      searchNlpg: 'False',
      classification: '',
    });
    assertNotBlocked(res, body, NAME);
    if (!res!.ok) throw new Error(`South Kesteven address lookup HTTP ${res!.status} (${redactUrl(LOOKUP_URL)})`);
    let parsed: unknown;
    try {
      parsed = JSON.parse(body ?? '');
    } catch {
      throw new Error('South Kesteven: address lookup did not return JSON');
    }
    return parseSouthKestevenAddresses(parsed, postcode);
  },

  async getCollections(address: BinAddress): Promise<BinCollection[]> {
    if (!/^\d+$/.test(address.uprn)) throw new Error('South Kesteven: invalid UPRN');
    const jar = new Jar();
    const page = await safeFetch(FORM_URL, { tag: TAG });
    if (!page) throw new Error(`South Kesteven form unreachable (${redactUrl(FORM_URL)})`);
    jar.take(page);
    const pageHtml = await page.text();
    assertNotBlocked(page, pageHtml, NAME);
    if (!page.ok) throw new Error(`South Kesteven form HTTP ${page.status}`);

    const fields = readSouthKestevenForm(pageHtml);
    fields[ADDRESS_FIELD] = `U${address.uprn}`;
    fields[`${ADDRESS_FIELD}-text`] = normalisePostcode(address.postcode ?? '');
    fields.Trigger = 'submit';

    const { res, body } = await postForm(SUBMIT_URL, fields, jar);
    assertNotBlocked(res, body, NAME);
    if (!res!.ok) throw new Error(`South Kesteven form submit HTTP ${res!.status} (${redactUrl(SUBMIT_URL)})`);
    return parseSouthKestevenCollections(body ?? '');
  },
};
