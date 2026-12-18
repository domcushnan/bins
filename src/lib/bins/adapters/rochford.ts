/**
 * Rochford District Council bin day adapter.
 * GSS: E07000075
 *
 * The lookup on www.rochford.gov.uk/bins-and-collections is a Drupal AJAX
 * form (form_id "waste_collection_block_ajax_form"). Its flow, with a small
 * cookie jar per lookup:
 *
 *   1. GET  /bins-and-collections → hidden form_build_id
 *   2. POST /bins-and-collections?ajax_form=1&_wrapper_format=drupal_ajax
 *        postcode, form_build_id, form_id, op "Find"
 *        → Drupal AJAX command list; the "insert" command holds a
 *          <select name="uprn"> of properties (values are the council's
 *          property ids) and a fresh form_build_id, or "No properties found"
 *   3. POST the same endpoint with uprn and op "View collection days"
 *        → monthly tables of <tr class="waste-collection__day"> rows, each
 *          with <time datetime="YYYY-MM-DD">, a type cell and a colour cell
 *
 * The calendar is the council's own published schedule (it already includes
 * bank holiday changes). Steps 1-2 are repeated for each schedule lookup
 * because the form state is tied to the build id.
 */

import { load } from 'cheerio';
import {collectionDateKey} from '../collection-time';
import type { BinAdapter } from './base';
import type { BinAddress, BinCollection } from '../types';
import {
  BROWSER_UA,
  assertNotBlocked,
  dedupeCollections,
  inferColour,
  normalisePostcode,
  redactUrl,
} from '../parsing';
import { londonToday } from './_localgov-strict';

const PAGE_URL = 'https://www.rochford.gov.uk/bins-and-collections';
const AJAX_URL = `${PAGE_URL}?ajax_form=1&_wrapper_format=drupal_ajax`;
const FORM_ID = 'waste_collection_block_ajax_form';
const TAG = 'Rochford';
const TIMEOUT_MS = 20_000;

interface DrupalCommand {
  command?: string;
  data?: unknown;
}

function clean(s: string): string {
  return s.replace(/\s+/g, ' ').trim();
}

/** The form_build_id of the waste form in a page or fragment. */
export function extractBuildId(html: string): string | null {
  const $ = load(html);
  const input = $(`input[name="form_id"][value="${FORM_ID}"]`).closest('form').find('input[name="form_build_id"]');
  const id = input.attr('value') ?? $('input[name="form_build_id"]').first().attr('value');
  return id ? id.trim() : null;
}

/** Join the HTML of the AJAX "insert" commands. Throws if the reply is not a command list. */
export function insertedHtml(json: unknown): string {
  if (!Array.isArray(json)) throw new Error(`${TAG} bins: unexpected AJAX reply`);
  return (json as DrupalCommand[])
    .filter(c => c && c.command === 'insert' && typeof c.data === 'string')
    .map(c => c.data as string)
    .join('\n');
}

/** Address options from the inserted fragment. [] for "No properties found". */
export function parseRochfordAddresses(fragment: string, postcode: string): BinAddress[] {
  const $ = load(fragment);
  const select = $('select[name="uprn"]').first();
  if (!select.length) {
    if (/no properties found/i.test($.text())) return [];
    throw new Error(`${TAG} bins: unexpected address reply`);
  }
  const tail = new RegExp(`[,.]?\\s*${postcode.replace(/\s+/g, '\\s*')}\\s*$`, 'i');
  const seen = new Set<string>();
  const out: BinAddress[] = [];
  select.find('option').each((_, el) => {
    const id = ($(el).attr('value') ?? '').trim();
    if (!id || seen.has(id)) return;
    const display = clean($(el).text()).replace(tail, '').trim();
    if (!display) return;
    seen.add(id);
    out.push({ uprn: id, display, postcode });
  });
  return out;
}

function binTypeFor(type: string): BinCollection['bin_type'] {
  if (/non[-\s]?recycl/i.test(type)) return 'general';
  if (/food/i.test(type)) return 'food';
  if (/garden/i.test(type)) return 'garden';
  if (/recycl/i.test(type)) return 'recycling';
  if (/refuse|rubbish|residual|general/i.test(type)) return 'general';
  return 'other';
}

function colourFor(type: BinCollection['bin_type'], badge: string): string {
  if (/purple/i.test(badge)) return 'purple';
  const c = inferColour(badge);
  return c === 'unknown' ? inferColour(type) : c;
}

/** Calendar rows from the schedule fragment, London today onward. */
export function parseRochfordSchedule(fragment: string, now: Date = new Date()): BinCollection[] {
  const $ = load(fragment);
  const rows = $('tr.waste-collection__day');
  if (!rows.length) {
    if ($('.waste-collection__schedule, .waste-collection__results').length) return [];
    // Non-domestic properties get "No collection schedule found".
    if (/no collection schedule found/i.test($.text())) return [];
    throw new Error(`${TAG} bins: unexpected schedule reply`);
  }
  const today = londonToday(now);
  const out: BinCollection[] = [];
  rows.each((_, tr) => {
    const date = ($(tr).find('time[datetime]').first().attr('datetime') ?? '').slice(0, 10);
    if (!collectionDateKey(date) || date < today) return;
    const type = clean($(tr).find('.waste-collection__day--type').text());
    const badge = clean($(tr).find('.waste-collection__day--colour').text());
    if (!type) return;
    const bin_type = binTypeFor(type);
    out.push({
      bin_type,
      date,
      colour: colourFor(bin_type, badge),
      frequency: 'unknown',
      dateSource: 'council',
      notes: badge ? `${type} (${badge})` : type,
    });
  });
  return dedupeCollections(out).sort((a, b) => a.date.localeCompare(b.date));
}

/** A tiny cookie-carrying client for one form session. */
class RochfordSession {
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

  private async send(url: string, init: RequestInit): Promise<string> {
    let res: Response | null = null;
    try {
      res = await fetch(url, { ...init, signal: AbortSignal.timeout(TIMEOUT_MS) });
    } catch {
      res = null;
    }
    const body = res ? await res.text() : null;
    assertNotBlocked(res, body, TAG);
    this.remember(res!);
    if (!res!.ok || body === null) throw new Error(`${TAG} bins HTTP ${res!.status} (${redactUrl(url)})`);
    return body;
  }

  async start(): Promise<string> {
    const id = extractBuildId(await this.send(PAGE_URL, { headers: this.headers() }));
    if (!id) throw new Error(`${TAG} bins: form not found on page`);
    return id;
  }

  async ajax(fields: Record<string, string>): Promise<string> {
    const body = await this.send(AJAX_URL, {
      method: 'POST',
      headers: this.headers({
        'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8',
        Accept: 'application/json, text/javascript, */*; q=0.01',
        'X-Requested-With': 'XMLHttpRequest',
        Referer: PAGE_URL,
      }),
      body: new URLSearchParams({ ...fields, form_id: FORM_ID, _triggering_element_name: 'op' }).toString(),
    });
    let json: unknown;
    try {
      json = JSON.parse(body);
    } catch {
      throw new Error(`${TAG} bins: AJAX reply was not JSON`);
    }
    return insertedHtml(json);
  }
}

async function findAddresses(session: RochfordSession, postcode: string): Promise<string> {
  const buildId = await session.start();
  return session.ajax({ postcode, form_build_id: buildId, _triggering_element_value: 'Find' });
}

export const rochfordAdapter: BinAdapter = {
  async lookupAddresses(postcode: string): Promise<BinAddress[]> {
    const pc = normalisePostcode(postcode);
    const fragment = await findAddresses(new RochfordSession(), pc);
    return parseRochfordAddresses(fragment, pc);
  },

  async getCollections(address: BinAddress): Promise<BinCollection[]> {
    const pc = normalisePostcode(address.postcode);
    const session = new RochfordSession();
    const fragment = await findAddresses(session, pc);
    const offered = parseRochfordAddresses(fragment, pc);
    if (!offered.some(a => a.uprn === address.uprn)) {
      throw new Error(`${TAG} bins: address is no longer offered for its postcode`);
    }
    const buildId = extractBuildId(fragment);
    if (!buildId) throw new Error(`${TAG} bins: form build id missing from address reply`);
    const schedule = await session.ajax({
      postcode: pc,
      uprn: address.uprn,
      form_build_id: buildId,
      _triggering_element_value: 'View collection days',
    });
    return parseRochfordSchedule(schedule);
  },
};
