/**
 * Erewash Borough Council bin day adapter.
 * GSS: E07000036
 *
 * "When is my bin day?" on www.erewash.gov.uk is a Drupal form whose address
 * search runs over Drupal's AJAX form API; the calendar page then reads a
 * JSON route on the same site. No session cookie is needed.
 *
 *   lookupAddresses
 *     1. GET  /bins-and-recycling/when-my-bin-day → form_build_id
 *     2. POST /bins-and-recycling/when-my-bin-day?ajax_form=1&_wrapper_format=drupal_ajax
 *        (postcode, form_build_id, form_id, _triggering_element_name=postcode)
 *        → Drupal AJAX commands; an "insert" command carries the re-rendered
 *          form with <select name="addresses">, option values are UPRNs
 *
 *   getCollections
 *     GET /bbd-whitespace/one-year-collection-dates-without-christmas?uprn=<uprn>
 *       → Drupal AJAX commands; the "settings" command holds
 *         collection_dates: { "12_2026": [{ date: "2026-12-19", service }] }
 *         (the route the site's own calendar page uses; dates already include
 *         holiday changes)
 */

import type { BinAdapter } from './base';
import type { BinAddress, BinCollection } from '../types';
import {
  assertNotBlocked,
  dedupeCollections,
  normalisePostcode,
  redactUrl,
  safeFetch,
} from '../parsing';
import { decodeHtmlText, londonToday } from './_localgov-strict';

export const EREWASH_GSS_CODE = 'E07000036';
const BASE = 'https://www.erewash.gov.uk';
const PAGE_URL = `${BASE}/bins-and-recycling/when-my-bin-day`;
const AJAX_URL = `${PAGE_URL}?ajax_form=1&_wrapper_format=drupal_ajax`;
const CALENDAR_URL = `${BASE}/bbd-whitespace/one-year-collection-dates-without-christmas`;
const FORM_ID = 'bbd_whitespace_bbd_whitespace_address_search';
const NAME = 'Erewash';

interface DrupalCommand {
  command?: string;
  data?: unknown;
  settings?: Record<string, unknown>;
}

interface ErewashDate {
  date?: string;
  service?: string;
}

function attr(tag: string, name: string): string | null {
  const m = new RegExp(`\\b${name}\\s*=\\s*"([^"]*)"`, 'i').exec(tag);
  return m ? decodeHtmlText(m[1]) : null;
}

/** Hidden fields of the address search form. Throws if the form is missing. */
export function parseErewashForm(html: string): Record<string, string> {
  const start = html.search(/<form\b[^>]*bbd-whitespace-address-search/i);
  if (start < 0) throw new Error('Erewash: address search form not found');
  const end = html.indexOf('</form>', start);
  const form = html.slice(start, end < 0 ? undefined : end);
  const fields: Record<string, string> = {};
  for (const m of form.matchAll(/<input\b[^>]*>/gi)) {
    if ((attr(m[0], 'type') ?? 'text').toLowerCase() !== 'hidden') continue;
    const name = attr(m[0], 'name');
    if (name) fields[name] = attr(m[0], 'value') ?? '';
  }
  if (!fields.form_build_id) throw new Error('Erewash: address search form is incomplete');
  return fields;
}

function asCommands(data: unknown, what: string): DrupalCommand[] {
  if (!Array.isArray(data)) throw new Error(`Erewash: unexpected ${what} response`);
  return data as DrupalCommand[];
}

/** Addresses from the AJAX answer to a postcode search. */
export function parseErewashAddresses(data: unknown, postcode: string): BinAddress[] {
  const commands = asCommands(data, 'address search');
  const html = commands
    .filter(c => c.command === 'insert' && typeof c.data === 'string')
    .map(c => c.data as string)
    .join('\n');
  if (!/bbd-whitespace-address-search/i.test(html)) {
    throw new Error('Erewash: unexpected address search response');
  }
  const select = /<select\b[^>]*name="addresses"[^>]*>([\s\S]*?)<\/select>/i.exec(html);
  if (!select) return [];
  const tail = new RegExp(`,?\\s*${postcode.replace(/\s+/g, '\\s*')}\\s*$`, 'i');
  const seen = new Set<string>();
  const out: BinAddress[] = [];
  for (const o of select[1].matchAll(/<option\b([^>]*)>([\s\S]*?)<\/option>/gi)) {
    const uprn = attr(o[1], 'value') ?? '';
    if (!/^\d{5,}$/.test(uprn) || seen.has(uprn)) continue;
    const display = decodeHtmlText(o[2]).replace(tail, '').trim();
    if (!display) continue;
    seen.add(uprn);
    out.push({ uprn, display, postcode });
  }
  return out;
}

function binType(service: string): BinCollection['bin_type'] {
  if (/food/i.test(service)) return 'food';
  if (/garden/i.test(service)) return 'garden';
  if (/glass/i.test(service)) return 'glass';
  if (/recycl/i.test(service)) return 'recycling';
  if (/domestic|refuse|residual|general/i.test(service)) return 'general';
  return 'other';
}

const COLOURS: Partial<Record<BinCollection['bin_type'], string>> = {
  general: 'black',
  recycling: 'blue',
  garden: 'brown',
};

const FREQUENCIES: Partial<Record<BinCollection['bin_type'], BinCollection['frequency']>> = {
  general: 'fortnightly',
  recycling: 'fortnightly',
  garden: 'fortnightly',
  food: 'weekly',
};

/** Upcoming collections from the calendar route's settings (London time). */
export function parseErewashCollections(data: unknown, now: Date = new Date()): BinCollection[] {
  const commands = asCommands(data, 'calendar');
  const settings = commands.find(c => c.command === 'settings' && c.settings?.collection_dates !== undefined)?.settings;
  if (!settings) throw new Error('Erewash: calendar response has no collection dates');
  const months = settings.collection_dates;
  if (Array.isArray(months) && months.length === 0) return [];
  if (!months || typeof months !== 'object') throw new Error('Erewash: unreadable collection dates');
  const today = londonToday(now);
  const out: BinCollection[] = [];
  for (const list of Object.values(months as Record<string, unknown>)) {
    if (!Array.isArray(list)) continue;
    for (const item of list as ErewashDate[]) {
      const date = item.date?.slice(0, 10);
      if (!date || !/^\d{4}-\d{2}-\d{2}$/.test(date) || date < today) continue;
      const service = (item.service ?? '').trim();
      const type = binType(service);
      out.push({
        bin_type: type,
        date,
        colour: COLOURS[type] ?? 'unknown',
        frequency: FREQUENCIES[type] ?? 'unknown',
        notes: service.replace(/\s+Collection Service$/i, '') || undefined,
      });
    }
  }
  return dedupeCollections(out).sort((a, b) => a.date.localeCompare(b.date));
}

async function request(url: string, init: Parameters<typeof safeFetch>[1], lookup: boolean): Promise<string> {
  const res = await safeFetch(url, { tag: NAME, ...init });
  const text = res ? await res.text() : null;
  if (lookup) assertNotBlocked(res, text, NAME);
  if (!res) throw new Error(`${NAME}: council site did not answer (${redactUrl(url)})`);
  if (!res.ok) throw new Error(`${NAME} HTTP ${res.status} (${redactUrl(url)})`);
  return text ?? '';
}

function parseJson(text: string, what: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    throw new Error(`Erewash: ${what} response was not JSON`);
  }
}

export const erewashAdapter: BinAdapter = {
  async lookupAddresses(rawPostcode: string): Promise<BinAddress[]> {
    const postcode = normalisePostcode(rawPostcode);
    const fields = parseErewashForm(await request(PAGE_URL, {}, true));
    const body = new URLSearchParams({
      ...fields,
      form_id: fields.form_id || FORM_ID,
      postcode,
      _triggering_element_name: 'postcode',
      _drupal_ajax: '1',
    });
    const text = await request(AJAX_URL, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8',
        Accept: 'application/json',
        'X-Requested-With': 'XMLHttpRequest',
        Referer: PAGE_URL,
      },
      body: body.toString(),
    }, true);
    return parseErewashAddresses(parseJson(text, 'address search'), postcode);
  },

  async getCollections(address: BinAddress): Promise<BinCollection[]> {
    if (!/^\d+$/.test(address.uprn)) throw new Error('Erewash: invalid UPRN');
    const text = await request(`${CALENDAR_URL}?uprn=${address.uprn}`, {
      headers: { Accept: 'application/json', 'X-Requested-With': 'XMLHttpRequest' },
    }, false);
    return parseErewashCollections(parseJson(text, 'calendar'));
  },
};
