/**
 * Rushcliffe Borough Council bin day adapter.
 * GSS: E07000176
 *
 * "Find My Bin Day" is a form on the council's self-service form builder
 * (selfservice.rushcliffe.gov.uk, an ASP.NET MVC "RenderForm" app):
 *
 *   lookupAddresses
 *     POST /core/addresslookup  query=<postcode>&searchNlpg=True&classification=
 *       → JSON [{ Key: "U<uprn>", Value: "<address>" }] ([] when none)
 *
 *   getCollections
 *     1. GET  /renderform?t=1242&k=<form key>  → antiforgery cookie, form GUID
 *        and the hidden fields of form#edit-item
 *     2. POST /renderform/Form  (those fields + FF3518=U<uprn>, Trigger=submit)
 *        → an HTML fragment: "Your next <b>grey</b> bin collections will be
 *          <b>22/12/2026</b> and <b>05/01/2027</b>", one line per bin.
 *
 * The form builder treats step 2 as a form submission (the response is titled
 * "Submission Complete"), so each schedule lookup may leave a submission
 * record on the council's side. Hence WRITES_ON_LOOKUP.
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

/** Fetching a schedule submits the council's form (see header). */
export const WRITES_ON_LOOKUP = true;

export const RUSHCLIFFE_GSS_CODE = 'E07000176';
const BASE = 'https://selfservice.rushcliffe.gov.uk';
const FORM_URL = `${BASE}/renderform?t=1242&k=86BDCD8DE8D868B9E23D10842A7A4FE0F1023CCA`;
const LOOKUP_URL = `${BASE}/core/addresslookup`;
const SUBMIT_URL = `${BASE}/renderform/Form`;
const ADDRESS_FIELD = 'FF3518';
const TAG = 'rushcliffe';
const NAME = 'Rushcliffe';

// ── Parsing (exported for tests) ──────────────────────────────────────────────

export function parseRushcliffeAddresses(body: unknown, postcode: string): BinAddress[] {
  // The lookup answers a list of {Key, Value}; tolerate the object form too.
  let pairs: Array<[unknown, unknown]>;
  if (Array.isArray(body)) {
    pairs = body.map((r) => [r?.Key, r?.Value] as [unknown, unknown]);
  } else if (body && typeof body === 'object') {
    pairs = Object.entries(body as Record<string, unknown>);
  } else {
    throw new Error('Rushcliffe: unexpected address lookup response');
  }
  const out: BinAddress[] = [];
  const seen = new Set<string>();
  for (const [key, label] of pairs) {
    const m = typeof key === 'string' ? /^U(\d+)$/.exec(key) : null;
    if (!m || typeof label !== 'string' || !label.trim() || seen.has(m[1])) continue;
    seen.add(m[1]);
    out.push({ uprn: m[1], display: label.replace(/\s+/g, ' ').trim(), postcode });
  }
  return out;
}

/** Hidden and text inputs of form#edit-item, by name. */
export function readRushcliffeForm(html: string): Record<string, string> {
  const start = html.search(/<form\b[^>]*\bid="edit-item"/i);
  if (start < 0) throw new Error('Rushcliffe: bin day form missing');
  const end = html.indexOf('</form>', start);
  const form = html.slice(start, end < 0 ? undefined : end);
  const fields: Record<string, string> = {};
  for (const m of form.matchAll(/<input\b[^>]*>/gi)) {
    const name = /\bname="([^"]*)"/i.exec(m[0])?.[1];
    if (!name) continue;
    fields[name] = decodeHtmlText(/\bvalue="([^"]*)"/i.exec(m[0])?.[1] ?? '');
  }
  if (!fields.__RequestVerificationToken || !fields.FormGuid) {
    throw new Error('Rushcliffe: bin day form is missing its tokens');
  }
  return fields;
}

function binType(name: string): BinCollection['bin_type'] {
  if (/garden|green/i.test(name)) return 'garden';
  if (/glass|purple/i.test(name)) return 'glass';
  if (/food/i.test(name)) return 'food';
  if (/blue|recycl/i.test(name)) return 'recycling';
  if (/grey|refuse|rubbish|general|black/i.test(name)) return 'general';
  return 'other';
}

function colour(name: string, type: BinCollection['bin_type']): string {
  if (/glass/i.test(name)) return 'purple';
  const named = /\b(grey|blue|green|black|brown|purple)\b/i.exec(name);
  if (named) return named[1].toLowerCase();
  if (type === 'garden') return 'green';
  return 'unknown';
}

function notes(name: string, type: BinCollection['bin_type']): string {
  switch (type) {
    case 'general': return 'Grey bin (refuse)';
    case 'recycling': return 'Blue bin (recycling)';
    case 'garden': return 'Green bin (garden waste)';
    case 'glass': return 'Glass bin (purple lid)';
    default: return name.charAt(0).toUpperCase() + name.slice(1);
  }
}

export function parseRushcliffeCollections(html: string, now: Date = new Date()): BinCollection[] {
  if (!/Your collection details|Next collection days/i.test(html)) {
    throw new Error('Rushcliffe: unexpected bin day result page');
  }
  const today = londonToday(now);
  const out: BinCollection[] = [];
  const lineRe = /Your next\s*<b>([^<]+)<\/b>([^<]*)bin collections? will be([\s\S]*?)(?:<br\s*\/?>|$)/gi;
  for (const m of html.matchAll(lineRe)) {
    const name = `${decodeHtmlText(m[1])} ${decodeHtmlText(m[2])}`.replace(/\s+/g, ' ').trim();
    const type = binType(name);
    for (const d of m[3].matchAll(/(\d{1,2}\/\d{1,2}\/\d{4})/g)) {
      const date = parseUkDate(d[1]);
      if (!date || date < today) continue;
      out.push({
        bin_type: type,
        date,
        colour: colour(name, type),
        frequency: type === 'glass' ? 'unknown' : 'fortnightly',
        notes: notes(name, type),
      });
    }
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

async function postForm(
  url: string,
  form: Record<string, string>,
  jar?: Jar,
): Promise<{ res: Response | null; body: string | null }> {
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

export const rushcliffeAdapter: BinAdapter = {
  async lookupAddresses(rawPostcode: string): Promise<BinAddress[]> {
    const pc = normalisePostcode(rawPostcode).replace(/\s+/g, '');
    // The council search expects the spaced form ("AB1 2CD").
    const postcode = pc.length > 3 ? `${pc.slice(0, -3)} ${pc.slice(-3)}` : pc;
    const { res, body } = await postForm(LOOKUP_URL, {
      query: postcode,
      searchNlpg: 'True',
      classification: '',
    });
    assertNotBlocked(res, body, NAME);
    if (!res!.ok) throw new Error(`Rushcliffe address lookup HTTP ${res!.status} (${redactUrl(LOOKUP_URL)})`);
    let parsed: unknown;
    try {
      parsed = JSON.parse(body ?? '');
    } catch {
      throw new Error('Rushcliffe: address lookup did not return JSON');
    }
    return parseRushcliffeAddresses(parsed, postcode);
  },

  async getCollections(address: BinAddress): Promise<BinCollection[]> {
    if (!/^\d+$/.test(address.uprn)) throw new Error('Rushcliffe: invalid UPRN');
    const jar = new Jar();
    const page = await safeFetch(FORM_URL, { tag: TAG });
    if (!page) throw new Error(`Rushcliffe form unreachable (${redactUrl(FORM_URL)})`);
    jar.take(page);
    const pageHtml = await page.text();
    assertNotBlocked(page, pageHtml, NAME);
    if (!page.ok) throw new Error(`Rushcliffe form HTTP ${page.status}`);

    const fields = readRushcliffeForm(pageHtml);
    fields[ADDRESS_FIELD] = `U${address.uprn}`;
    fields[`${ADDRESS_FIELD}-text`] = normalisePostcode(address.postcode ?? '');
    fields.Trigger = 'submit';

    const { res, body } = await postForm(SUBMIT_URL, fields, jar);
    assertNotBlocked(res, body, NAME);
    if (!res!.ok) throw new Error(`Rushcliffe form submit HTTP ${res!.status} (${redactUrl(SUBMIT_URL)})`);
    return parseRushcliffeCollections(body ?? '');
  },
};
