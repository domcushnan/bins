/**
 * Gedling Borough Council bin day adapter.
 * GSS: E07000173
 *
 * The council's "When is my bin collection?" page links to a Netcall Liberty
 * Create site, waste.digital.gedling.gov.uk. Its pages are shells whose
 * content the site's own loader fetches as JSON:
 *
 *   1. GET  /w/webpage/bin-collections
 *        → session cookies, `var CSRF = '…'`, `var AJAX_URL = '…'`
 *   2. POST same URL  _update_page_content_request=1&form_check_ajax=<csrf>
 *        → { data: "<html>" } with the address form: an address type-ahead
 *          (settings in its data-params), hidden form tokens and the submit
 *          destination.
 *
 *   lookupAddresses
 *     3. POST <AJAX_URL>&ajax_action=html_get_type_ahead_results with the
 *        type-ahead's settings and search_string=<postcode>
 *        → `<li data-id="<record id>" aria-label="<address>">` items, or a
 *          "No results" hint.
 *
 *   getCollections (address.uprn holds the record id from step 3)
 *     3. POST the form (tokens + record id) to its submit destination
 *        → { status: "redirect", redirect_url: "/w/webpage/bin-collections-4-weeks?…" }
 *     4. POST redirect_url  _update_page_content_request=1
 *        → { data: "<html>" } with a table of rows; each row's cells carry
 *          data-current_value: service name, then "18/12/2026".
 *
 * The site stores each submission of step 3 as a new record (the redirect's
 * record id moves on with every lookup), so fetching a schedule writes on the
 * council's side. Hence WRITES_ON_LOOKUP. Finding addresses is read-only.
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
import { flattenParams } from './north-hertfordshire';

/** Fetching a schedule submits the council's form (see header). */
export const WRITES_ON_LOOKUP = true;

export const GEDLING_GSS_CODE = 'E07000173';
const BASE = 'https://waste.digital.gedling.gov.uk';
const PAGE_URL = `${BASE}/w/webpage/bin-collections`;
const NAME = 'Gedling';
const TIMEOUT_MS = 20_000;

/** Decode an HTML attribute value (entities only, keeps whitespace). */
function unescapeAttr(s: string): string {
  return s
    .replace(/&quot;/g, '"')
    .replace(/&#0?39;|&apos;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)))
    .replace(/&amp;/g, '&');
}

export interface GedlingShell {
  csrf: string;
  ajaxUrl: string;
}

export function parseGedlingShell(html: string): GedlingShell {
  const csrf = /var CSRF = '([^']+)'/.exec(html)?.[1];
  const ajaxUrl = /var AJAX_URL =\s*'([^']+)'/.exec(html)?.[1];
  if (!csrf || !ajaxUrl) throw new Error('Gedling: page is missing its session details');
  return { csrf, ajaxUrl };
}

export interface GedlingForm {
  typeAhead: Record<string, unknown>;
  fields: Record<string, string>;
  valueField: string;
  submitUrl: string;
}

/** The address form: the page_widget_group form that holds the type-ahead. */
export function parseGedlingForm(html: string): GedlingForm {
  const marker = html.search(/data-instance_name="system_presenter_input_relation_path_type_ahead"/i);
  if (marker < 0) throw new Error('Gedling: address search missing');
  const params = /data-instance_name="system_presenter_input_relation_path_type_ahead"\s+data-params="([^"]*)"/i
    .exec(html.slice(marker))?.[1];
  const formStart = html.lastIndexOf('<form', marker);
  if (!params || formStart < 0) throw new Error('Gedling: address form missing');
  let typeAhead: Record<string, unknown>;
  try {
    typeAhead = JSON.parse(unescapeAttr(params)) as Record<string, unknown>;
  } catch {
    throw new Error('Gedling: unreadable address search settings');
  }
  const formEnd = html.indexOf('</form>', marker);
  const form = html.slice(formStart, formEnd < 0 ? undefined : formEnd);
  const submitUrl = /data-submit_destination="([^"]+)"/i.exec(form)?.[1];

  const fields: Record<string, string> = {};
  let valueField = '';
  for (const m of form.matchAll(/<input\b[^>]*>/gi)) {
    const tag = m[0];
    const name = /\bname="([^"]*)"/i.exec(tag)?.[1];
    if (!name) continue;
    const type = /\btype="([^"]*)"/i.exec(tag)?.[1]?.toLowerCase() ?? 'text';
    const value = unescapeAttr(/\bvalue="([^"]*)"/i.exec(tag)?.[1] ?? '');
    if (/\brelation_path_value\b/.test(tag)) valueField = unescapeAttr(name);
    if (type === 'hidden' || type === 'submit') fields[unescapeAttr(name)] = value;
  }
  if (!submitUrl || !valueField || !fields.form_check) {
    throw new Error('Gedling: address form is incomplete');
  }
  return { typeAhead, fields, valueField, submitUrl: unescapeAttr(submitUrl) };
}

/** Addresses from the type-ahead results. */
export function parseGedlingAddresses(html: string, postcode: string): BinAddress[] {
  const out: BinAddress[] = [];
  const seen = new Set<string>();
  const tail = new RegExp(`,?\\s*${postcode.replace(/\s+/g, '\\s*')}\\s*$`, 'i');
  for (const m of html.matchAll(/<li\b[^>]*>/gi)) {
    const id = /\bdata-id="(\d+)"/i.exec(m[0])?.[1];
    const label = /\baria-label="([^"]*)"/i.exec(m[0])?.[1];
    if (!id || !label || seen.has(id)) continue;
    const display = decodeHtmlText(unescapeAttr(label)).replace(tail, '').trim();
    if (!display) continue;
    seen.add(id);
    out.push({ uprn: id, display, postcode });
  }
  if (!out.length && !/type_ahead_hint|result_list|no results/i.test(html)) {
    throw new Error('Gedling: unexpected address search response');
  }
  return out;
}

function binType(service: string): BinCollection['bin_type'] {
  if (/glass/i.test(service)) return 'glass';
  if (/garden/i.test(service)) return 'garden';
  if (/food/i.test(service)) return 'food';
  if (/recycl|green bin/i.test(service)) return 'recycling';
  if (/domestic|refuse|residual|general|black bin/i.test(service)) return 'general';
  return 'other';
}

/** Upcoming collections from the details page's table (London time). */
export function parseGedlingCollections(html: string, now: Date = new Date()): BinCollection[] {
  const rows = html.split(/<tr\b[^>]*\bpage_fragment_collection\b[^>]*>/i).slice(1);
  if (!rows.length) {
    if (/Next collections/i.test(html)) return [];
    throw new Error('Gedling: unexpected collection details page');
  }
  const today = londonToday(now);
  const out: BinCollection[] = [];
  for (const row of rows) {
    const cells = [...row.split(/<\/tr>/i)[0].matchAll(/data-current_value="([^"]*)"/gi)]
      .map(m => decodeHtmlText(unescapeAttr(m[1])));
    const dateAt = cells.findIndex(c => /^\d{1,2}\/\d{1,2}\/\d{4}$/.test(c));
    if (dateAt < 0) continue;
    const date = parseUkDate(cells[dateAt]);
    if (!date || date < today) continue;
    const service = cells.find((c, i) => i !== dateAt && c) ?? '';
    // The council can return trade rounds even for a numbered address.
    if (/\b(?:trade|commercial|business)\b/i.test(service)) continue;
    const type = binType(service);
    out.push({
      bin_type: type,
      date,
      colour: 'unknown',
      frequency: 'unknown',
      dateSource:'council',
      notes: service.replace(/\s+Collection Service$/i, '') || undefined,
    });
  }
  return dedupeCollections(out).sort((a, b) => a.date.localeCompare(b.date));
}

/** One Liberty Create session: cookies plus the page's CSRF token. */
class Session {
  private cookies = new Map<string, string>();
  shell: GedlingShell | null = null;

  private take(res: Response) {
    const list = typeof res.headers.getSetCookie === 'function' ? res.headers.getSetCookie() : [];
    for (const c of list) {
      const [pair] = c.split(';');
      const eq = pair.indexOf('=');
      if (eq > 0) this.cookies.set(pair.slice(0, eq).trim(), pair.slice(eq + 1).trim());
    }
  }

  async request(url: string, body?: URLSearchParams): Promise<string> {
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
    const text = res ? await res.text() : null;
    assertNotBlocked(res, text, NAME);
    this.take(res!);
    if (!res!.ok) throw new Error(`${NAME} HTTP ${res!.status} (${redactUrl(url)})`);
    return text ?? '';
  }

  async pageJson(url: string): Promise<Record<string, unknown>> {
    const body = new URLSearchParams({ _update_page_content_request: '1', form_check_ajax: this.shell!.csrf });
    const text = await this.request(url, body);
    try {
      return JSON.parse(text) as Record<string, unknown>;
    } catch {
      throw new Error('Gedling: page content was not JSON');
    }
  }

  async open(): Promise<GedlingForm> {
    this.shell = parseGedlingShell(await this.request(PAGE_URL));
    const content = await this.pageJson(PAGE_URL);
    if (typeof content.data !== 'string') throw new Error('Gedling: page content missing');
    return parseGedlingForm(content.data);
  }
}

export const gedlingAdapter: BinAdapter = {
  async lookupAddresses(rawPostcode: string): Promise<BinAddress[]> {
    const postcode = normalisePostcode(rawPostcode);
    const session = new Session();
    const form = await session.open();
    const body = new URLSearchParams();
    for (const key of ['levels', 'display_limit', 'presenter_settings', 'settings']) {
      flattenParams(key, form.typeAhead[key], body);
    }
    body.set('search_string', postcode);
    body.set('context_page_id', /webpage_subpage_id=([A-Z0-9]+)/.exec(session.shell!.ajaxUrl)?.[1] ?? '');
    body.set('form_check_ajax', session.shell!.csrf);
    const url = `${BASE}${session.shell!.ajaxUrl}&ajax_action=html_get_type_ahead_results`;
    return parseGedlingAddresses(await session.request(url, body), postcode);
  },

  async getCollections(address: BinAddress): Promise<BinCollection[]> {
    if (!/^\d+$/.test(address.uprn)) throw new Error('Gedling: invalid address id');
    const session = new Session();
    const form = await session.open();
    const body = new URLSearchParams(form.fields);
    body.set(form.valueField, address.uprn);
    body.set('_update_page_content_request', '1');
    body.set('form_check_ajax', session.shell!.csrf);
    let reply: { status?: string; redirect_url?: string };
    try {
      reply = JSON.parse(await session.request(new URL(form.submitUrl, BASE).toString(), body));
    } catch (err) {
      if (err instanceof SyntaxError) throw new Error('Gedling: address submit was not JSON');
      throw err;
    }
    if (reply.status !== 'redirect' || !reply.redirect_url) {
      throw new Error('Gedling: address was not accepted');
    }
    const details = await session.pageJson(new URL(reply.redirect_url, BASE).toString());
    if (typeof details.data !== 'string') throw new Error('Gedling: details content missing');
    return parseGedlingCollections(details.data);
  },
};
