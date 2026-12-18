/**
 * North Hertfordshire Council bin day adapter.
 * GSS: E07000099
 *
 * The council's "find your bin collection day" link goes to a Netcall
 * Liberty Create site, waste.nc.north-herts.gov.uk. Its pages are shells
 * whose content the site's own loader fetches as JSON, so the flow is:
 *
 *   1. GET  /w/webpage/find-bin-collection-day-input-address
 *        → session cookies, `var CSRF = '…'`, `var AJAX_URL = '…'`
 *   2. POST same URL  _update_page_content_request=1&form_check_ajax=<csrf>
 *        → { data: "<html>" } holding the address form: an address
 *          type-ahead (settings in its data-params), hidden form tokens and
 *          the submit destination.
 *
 *   lookupAddresses
 *     3. POST <AJAX_URL>&ajax_action=html_get_type_ahead_results with the
 *        type-ahead's settings and search_string=<postcode>
 *        → `<li data-id="<record id>" aria-label="<address>">`, or a
 *          "No results" hint.
 *
 *   getCollections (address.uprn holds the record id from step 3)
 *     3. POST the form (tokens + record id) to its submit destination
 *        → { status: "redirect", redirect_url: ".../find-bin-collection-day-show-details?..." }
 *     4. POST redirect_url  _update_page_content_request=1
 *        → { data: "<html>" } with one card per stream: stream name, lid
 *          colour, "Next collection" + "Thursday 24th December 2026",
 *          "Collection cycle" + "Every Friday" / "Every 3rd Friday" / ...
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
} from '../parsing';
import { decodeHtmlText, londonToday } from './_localgov-strict';

export const NORTH_HERTFORDSHIRE_GSS_CODE = 'E07000099';
const BASE = 'https://waste.nc.north-herts.gov.uk';
const PAGE_URL = `${BASE}/w/webpage/find-bin-collection-day-input-address`;
const NAME = 'North Hertfordshire';
const TIMEOUT_MS = 20_000;

// ── Parsing (exported for tests) ──────────────────────────────────────────────

/** Decode an HTML attribute value (entities only, keeps whitespace). */
function attr(s: string): string {
  return s
    .replace(/&quot;/g, '"')
    .replace(/&#0?39;|&apos;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)))
    .replace(/&amp;/g, '&');
}

export interface NorthHertsShell {
  csrf: string;
  ajaxUrl: string;
}

export function parseNorthHertsShell(html: string): NorthHertsShell {
  const csrf = /var CSRF = '([^']+)'/.exec(html)?.[1];
  const ajaxUrl = /var AJAX_URL =\s*'([^']+)'/.exec(html)?.[1];
  if (!csrf || !ajaxUrl) throw new Error('North Hertfordshire: page is missing its session details');
  return { csrf, ajaxUrl };
}

export interface NorthHertsForm {
  /** Settings the address type-ahead sends with each search. */
  typeAhead: Record<string, unknown>;
  /** Hidden and submit fields of the address form. */
  fields: Record<string, string>;
  /** Name of the field that carries the chosen address record id. */
  valueField: string;
  submitUrl: string;
}

export function parseNorthHertsForm(html: string): NorthHertsForm {
  const paramsMatch =
    /data-instance_name="system_presenter_input_relation_path_type_ahead"\s+data-params="([^"]*)"/i.exec(html);
  const formStart = html.search(/<form\b[^>]*class="page_widget_group"/i);
  if (!paramsMatch || formStart < 0) throw new Error('North Hertfordshire: address form missing');
  let typeAhead: Record<string, unknown>;
  try {
    typeAhead = JSON.parse(attr(paramsMatch[1])) as Record<string, unknown>;
  } catch {
    throw new Error('North Hertfordshire: unreadable address search settings');
  }
  const formEnd = html.indexOf('</form>', formStart);
  const form = html.slice(formStart, formEnd < 0 ? undefined : formEnd);
  const submitUrl = /data-submit_destination="([^"]+)"/i.exec(form)?.[1];

  const fields: Record<string, string> = {};
  let valueField = '';
  for (const m of form.matchAll(/<input\b[^>]*>/gi)) {
    const tag = m[0];
    const name = /\bname="([^"]*)"/i.exec(tag)?.[1];
    if (!name) continue;
    const type = /\btype="([^"]*)"/i.exec(tag)?.[1]?.toLowerCase() ?? 'text';
    const value = attr(/\bvalue="([^"]*)"/i.exec(tag)?.[1] ?? '');
    if (/\brelation_path_value\b/.test(tag)) valueField = attr(name);
    if (type === 'hidden' || type === 'submit') fields[attr(name)] = value;
  }
  if (!submitUrl || !valueField || !fields.form_check) {
    throw new Error('North Hertfordshire: address form is incomplete');
  }
  return { typeAhead, fields, valueField, submitUrl: attr(submitUrl) };
}

/** Serialise nested values the way jQuery.param does (key[sub]=v, key[]=v). */
export function flattenParams(prefix: string, value: unknown, out: URLSearchParams): void {
  if (Array.isArray(value)) {
    value.forEach((v, i) => {
      const nested = v !== null && typeof v === 'object';
      flattenParams(`${prefix}[${nested ? i : ''}]`, v, out);
    });
  } else if (value !== null && typeof value === 'object') {
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) flattenParams(`${prefix}[${k}]`, v, out);
  } else if (value !== undefined) {
    out.append(prefix, value === null ? '' : String(value));
  }
}

export function parseNorthHertsResults(html: string, postcode: string): BinAddress[] {
  const out: BinAddress[] = [];
  const seen = new Set<string>();
  for (const m of html.matchAll(/<li\b[^>]*>/gi)) {
    const id = /\bdata-id="(\d+)"/i.exec(m[0])?.[1];
    const label = /\baria-label="([^"]*)"/i.exec(m[0])?.[1];
    if (!id || !label || seen.has(id)) continue;
    seen.add(id);
    out.push({ uprn: id, display: decodeHtmlText(attr(label)), postcode });
  }
  if (!out.length && !/type_ahead_hint|result_list/i.test(html)) {
    throw new Error('North Hertfordshire: unexpected address search response');
  }
  return out;
}

function binType(name: string): BinCollection['bin_type'] {
  if (/food/i.test(name)) return 'food';
  if (/garden/i.test(name)) return 'garden';
  if (/glass/i.test(name)) return 'glass';
  if (/non-recyclable|refuse|residual|general/i.test(name)) return 'general';
  if (/recycl|paper|card/i.test(name)) return 'recycling';
  return 'other';
}

function frequency(cycle: string): BinCollection['frequency'] {
  if (/fortnight|every\s+(?:2nd|other)/i.test(cycle)) return 'fortnightly';
  if (/every\s+\d+(?:st|nd|rd|th)\b/i.test(cycle)) return 'unknown';
  if (/^every\s+\w+day$/i.test(cycle.trim())) return 'weekly';
  return 'unknown';
}

export function parseNorthHertsCollections(html: string, now: Date = new Date()): BinCollection[] {
  if (!/Next collection/i.test(html)) {
    if (/Next bin collection days for/i.test(html)) return [];
    throw new Error('North Hertfordshire: unexpected collection details page');
  }
  const today = londonToday(now);
  const out: BinCollection[] = [];
  // The card's class attribute itself contains a stray ">", so match to its closing quote.
  for (const card of html.split(/<div\b[^>]*\blisting_template_record\b[^"]*"[^>]*>/i).slice(1)) {
    const lines = card
      .replace(/<(?:br|\/p|\/td|\/tr|\/strong|\/span|\/div)\b[^>]*>/gi, '\n')
      .split('\n')
      .map(l => decodeHtmlText(l))
      .filter(Boolean);
    const next = lines.findIndex(l => /^Next collection$/i.test(l));
    if (next < 1 || !lines[next + 1]) continue;
    const name = lines[0];
    const date = parseUkDate(lines[next + 1]);
    if (!date || date < today) continue;
    const cycleAt = lines.findIndex(l => /^Collection cycle$/i.test(l));
    const cycle = cycleAt >= 0 ? lines[cycleAt + 1] ?? '' : '';
    const container = lines.find(l => /\b(?:lid bin|caddy|bin|sack|box)\b/i.test(l) && l !== name) ?? '';
    const type = binType(name);
    out.push({
      bin_type: type,
      date,
      colour: /^(\w+)\s/.exec(container)?.[1]?.toLowerCase() ?? 'unknown',
      frequency: frequency(cycle),
      notes: [name, container].filter(Boolean).join(' - '),
    });
  }
  return dedupeCollections(out).sort((a, b) => a.date.localeCompare(b.date));
}

// ── HTTP ──────────────────────────────────────────────────────────────────────

/** One Liberty Create session: cookies plus the page's CSRF token. */
class Session {
  private cookies = new Map<string, string>();
  shell: NorthHertsShell | null = null;

  private take(res: Response) {
    const list = typeof res.headers.getSetCookie === 'function' ? res.headers.getSetCookie() : [];
    for (const c of list) {
      const [pair] = c.split(';');
      const eq = pair.indexOf('=');
      if (eq > 0) this.cookies.set(pair.slice(0, eq).trim(), pair.slice(eq + 1).trim());
    }
  }

  private async send(url: string, body?: URLSearchParams): Promise<{ res: Response | null; text: string | null }> {
    const headers: Record<string, string> = { 'User-Agent': BROWSER_UA };
    if (this.cookies.size) headers.Cookie = [...this.cookies].map(([k, v]) => `${k}=${v}`).join('; ');
    if (body) {
      headers['Content-Type'] = 'application/x-www-form-urlencoded; charset=UTF-8';
      headers['X-Requested-With'] = 'XMLHttpRequest';
    }
    let res: Response | null = null;
    try {
      res = await fetch(url, {
        method: body ? 'POST' : 'GET',
        headers,
        body: body?.toString(),
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
    } catch {
      res = null;
    }
    if (res) this.take(res);
    return { res, text: res ? await res.text() : null };
  }

  /** Fetch, refusing blocks and non-2xx answers. */
  async request(url: string, body?: URLSearchParams): Promise<string> {
    const { res, text } = await this.send(url, body);
    assertNotBlocked(res, text, NAME);
    if (!res!.ok) throw new Error(`North Hertfordshire HTTP ${res!.status} (${redactUrl(url)})`);
    return text ?? '';
  }

  /** The loader's JSON for a page, as the site's own script requests it. */
  async pageJson(url: string): Promise<Record<string, unknown>> {
    const body = new URLSearchParams({ _update_page_content_request: '1', form_check_ajax: this.shell!.csrf });
    const text = await this.request(url, body);
    try {
      return JSON.parse(text) as Record<string, unknown>;
    } catch {
      throw new Error('North Hertfordshire: page content was not JSON');
    }
  }

  async open(): Promise<NorthHertsForm> {
    this.shell = parseNorthHertsShell(await this.request(PAGE_URL));
    const content = await this.pageJson(PAGE_URL);
    if (typeof content.data !== 'string') throw new Error('North Hertfordshire: page content missing');
    return parseNorthHertsForm(content.data);
  }
}

async function searchAddresses(session: Session, form: NorthHertsForm, postcode: string): Promise<BinAddress[]> {
  const body = new URLSearchParams();
  for (const key of ['levels', 'display_limit', 'presenter_settings', 'settings']) {
    flattenParams(key, form.typeAhead[key], body);
  }
  body.set('search_string', postcode);
  body.set('context_page_id', /webpage_subpage_id=([A-Z0-9]+)/.exec(session.shell!.ajaxUrl)?.[1] ?? '');
  body.set('form_check_ajax', session.shell!.csrf);
  const url = `${BASE}${session.shell!.ajaxUrl}&ajax_action=html_get_type_ahead_results`;
  return parseNorthHertsResults(await session.request(url, body), postcode);
}

export const northHertfordshireAdapter: BinAdapter = {
  async lookupAddresses(rawPostcode: string): Promise<BinAddress[]> {
    const postcode = normalisePostcode(rawPostcode);
    const session = new Session();
    const form = await session.open();
    return searchAddresses(session, form, postcode);
  },

  async getCollections(address: BinAddress): Promise<BinCollection[]> {
    if (!/^\d+$/.test(address.uprn)) throw new Error('North Hertfordshire: invalid address id');
    const session = new Session();
    const form = await session.open();

    const body = new URLSearchParams(form.fields);
    body.set(form.valueField, address.uprn);
    body.set('_update_page_content_request', '1');
    body.set('form_check_ajax', session.shell!.csrf);
    const submitUrl = new URL(form.submitUrl, BASE).toString();
    let reply: { status?: string; redirect_url?: string };
    try {
      reply = JSON.parse(await session.request(submitUrl, body));
    } catch (err) {
      if (err instanceof SyntaxError) throw new Error('North Hertfordshire: address submit was not JSON');
      throw err;
    }
    if (reply.status !== 'redirect' || !reply.redirect_url) {
      throw new Error('North Hertfordshire: address was not accepted');
    }
    const detailsUrl = new URL(reply.redirect_url, BASE).toString();
    const details = await session.pageJson(detailsUrl);
    if (typeof details.data !== 'string') throw new Error('North Hertfordshire: details content missing');
    return parseNorthHertsCollections(details.data);
  },
};
