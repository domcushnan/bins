/**
 * Sevenoaks District Council bin day adapter.
 * GSS: E07000111
 *
 * The council's "Find your waste collection day" tool is a Netcall Create
 * (oncreate.app) web page. Its address picker is a small widget that talks to
 * the page with "handle_event" posts, so no browser is needed:
 *
 *   1. GET  /w/webpage/waste-collection-day
 *        → session cookie, the page CSRF value and its webpage_token
 *   2. POST same page ?…&widget_action=handle_event
 *        code_action=search, code_params={"search_item": postcode}
 *        → JSON { response: { text: <count>, options: [{ id, summary_address }] } }
 *   3. POST handle_event with code_action=address_selected, {"selected": id}
 *        → JSON { response: { url } }, a signed link to the results page
 *   4. GET  that url with X-Requested-With (same session cookie)
 *        → JSON { data: <html> }. Each stream is a heading ("Recycling",
 *          "General waste", "Food", "Garden waste") followed by
 *          "Your next collection date is" and a date like
 *          "Thursday, 24 December 2026".
 *
 * The id stored as `uprn` is the tool's own property id, not an OS UPRN.
 */

import type { BinAdapter } from './base';
import type { BinAddress, BinCollection } from '../types';
import {
  BROWSER_UA,
  assertNotBlocked,
  dedupeCollections,
  normalisePostcode,
  parseUkDate,
} from '../parsing';
import { decodeHtmlText, londonToday } from './_localgov-strict';

const GSS_CODE = 'E07000111';
const ORIGIN = 'https://sevenoaks-dc-host01.oncreate.app';
const PAGE_PATH = '/w/webpage/waste-collection-day';
const PAGE_ID = 'PAG0001509GBDJR1';
const CELL_ID = 'PCL0012033GBDJR1';
const TAG = 'Sevenoaks';
const TIMEOUT_MS = 20_000;

interface AddressOption { id?: string | number | null; summary_address?: string }
interface EventResponse {
  result?: string;
  response?: { text?: number | string; options?: AddressOption[]; url?: string } | false;
}

// ── HTTP session ─────────────────────────────────────────────────────────────

class CreateSession {
  private cookies = new Map<string, string>();
  private csrf = '';
  private eventUrl = '';

  private absorb(res: Response): void {
    const list = typeof res.headers.getSetCookie === 'function' ? res.headers.getSetCookie() : [];
    for (const c of list) {
      const kv = c.split(';')[0];
      const i = kv.indexOf('=');
      if (i > 0) this.cookies.set(kv.slice(0, i).trim(), kv.slice(i + 1).trim());
    }
  }

  private headers(extra: Record<string, string> = {}): Record<string, string> {
    const h: Record<string, string> = { 'User-Agent': BROWSER_UA, ...extra };
    if (this.cookies.size) h.Cookie = [...this.cookies].map(([k, v]) => `${k}=${v}`).join('; ');
    return h;
  }

  private async fetchText(url: string, init: RequestInit): Promise<{ res: Response | null; body: string | null }> {
    try {
      const res = await fetch(url, { ...init, redirect: 'manual', signal: AbortSignal.timeout(TIMEOUT_MS) });
      this.absorb(res);
      return { res, body: await res.text() };
    } catch {
      return { res: null, body: null };
    }
  }

  /** Load the page for its CSRF value and token. */
  async open(): Promise<void> {
    const { res, body } = await this.fetchText(`${ORIGIN}${PAGE_PATH}`, { headers: this.headers() });
    assertNotBlocked(res, body, TAG);
    if (!res!.ok) throw new Error(`${TAG}: page HTTP ${res!.status}`);
    const csrf = /var CSRF = '([0-9a-f]+)'/.exec(body ?? '')?.[1];
    const token = /webpage_token=([0-9a-f]+)/.exec(body ?? '')?.[1];
    if (!csrf || !token) throw new Error(`${TAG}: unexpected page (no form token)`);
    this.csrf = csrf;
    const params = new URLSearchParams({
      webpage_subpage_id: PAGE_ID,
      webpage_token: token,
      widget_action: 'handle_event',
    });
    this.eventUrl = `${ORIGIN}${PAGE_PATH}?${params}`;
  }

  /** Fire one of the address widget's events. */
  async trigger(action: string, params: Record<string, string>): Promise<EventResponse> {
    const form = new URLSearchParams({
      code_action: action,
      code_params: JSON.stringify(params),
      action_cell_id: CELL_ID,
      action_page_id: PAGE_ID,
      form_check_ajax: this.csrf,
    });
    const { res, body } = await this.fetchText(this.eventUrl, {
      method: 'POST',
      headers: this.headers({
        'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8',
        'X-Requested-With': 'XMLHttpRequest',
        Accept: 'application/json',
      }),
      body: form.toString(),
    });
    assertNotBlocked(res, body, TAG);
    if (!res!.ok) throw new Error(`${TAG}: ${action} HTTP ${res!.status}`);
    let json: EventResponse;
    try {
      json = JSON.parse(body ?? '') as EventResponse;
    } catch {
      throw new Error(`${TAG}: ${action} returned an unexpected response`);
    }
    if (json.result !== 'success') throw new Error(`${TAG}: ${action} failed`);
    return json;
  }

  /** Fetch the results page body (the page's own XHR form, JSON-wrapped HTML). */
  async results(url: string): Promise<string> {
    const { res, body } = await this.fetchText(url, {
      headers: this.headers({ 'X-Requested-With': 'XMLHttpRequest', Accept: 'application/json' }),
    });
    if (!res) throw new Error(`${TAG}: results page did not answer`);
    if (!res.ok) throw new Error(`${TAG}: results page HTTP ${res.status}`);
    try {
      const json = JSON.parse(body ?? '') as { data?: unknown };
      if (typeof json.data !== 'string') throw new Error('no data');
      return json.data;
    } catch {
      throw new Error(`${TAG}: results page returned an unexpected response`);
    }
  }
}

// ── Parsing ──────────────────────────────────────────────────────────────────

export function parseSevenoaksAddresses(json: EventResponse, postcode: string): BinAddress[] {
  const resp = json.response;
  if (!resp || !Array.isArray(resp.options)) throw new Error(`${TAG}: search returned no option list`);
  const out: BinAddress[] = [];
  const seen = new Set<string>();
  for (const o of resp.options) {
    const id = o.id === null || o.id === undefined ? '' : String(o.id).trim();
    const display = (o.summary_address ?? '').trim();
    if (!/^\d+$/.test(id) || !display || seen.has(id)) continue;
    seen.add(id);
    out.push({ uprn: id, display, postcode });
  }
  return out;
}

function streamFor(heading: string): { bin_type: BinCollection['bin_type']; colour: string } {
  // Only the general waste bin's colour is shown on the page (a black bin).
  if (/garden/i.test(heading)) return { bin_type: 'garden', colour: 'unknown' };
  if (/food/i.test(heading)) return { bin_type: 'food', colour: 'unknown' };
  if (/recycl/i.test(heading)) return { bin_type: 'recycling', colour: 'unknown' };
  if (/general|refuse|rubbish/i.test(heading)) return { bin_type: 'general', colour: 'black' };
  return { bin_type: 'other', colour: 'unknown' };
}

const HEADING_RE = /\b([A-Z][a-z]+(?: [a-z]+)?) Your next collection date is/g;
const DATE_RE = /\b(?:Mon|Tues|Wednes|Thurs|Fri|Satur|Sun)day, (\d{1,2} [A-Z][a-z]+ \d{4})\b/g;

/** Streams and their next dates from the results page; past dates dropped. */
export function parseSevenoaksCollections(html: string, now: Date = new Date()): BinCollection[] {
  const text = decodeHtmlText(
    html.replace(/<script[\s\S]*?<\/script>/gi, ' ').replace(/<style[\s\S]*?<\/style>/gi, ' ').replace(/<[^>]+>/g, ' '),
  );
  const heads = [...text.matchAll(HEADING_RE)];
  if (!heads.length) {
    if (/Refuse Day|Address/.test(text)) return [];
    throw new Error(`${TAG}: unexpected results page`);
  }
  const today = londonToday(now);
  const out: BinCollection[] = [];
  heads.forEach((h, i) => {
    const start = h.index! + h[0].length;
    const end = i + 1 < heads.length ? heads[i + 1].index! : text.length;
    const { bin_type, colour } = streamFor(h[1]);
    for (const d of text.slice(start, end).matchAll(DATE_RE)) {
      const date = parseUkDate(d[1]);
      if (!date || date < today) continue;
      out.push({ bin_type, date, colour, frequency: 'unknown', notes: h[1] });
    }
  });
  return dedupeCollections(out).sort((a, b) => a.date.localeCompare(b.date));
}

export const sevenoaksAdapter: BinAdapter = {
  async lookupAddresses(rawPostcode: string): Promise<BinAddress[]> {
    const postcode = normalisePostcode(rawPostcode);
    const session = new CreateSession();
    await session.open();
    const json = await session.trigger('search', { search_item: postcode });
    return parseSevenoaksAddresses(json, postcode);
  },

  async getCollections(address: BinAddress): Promise<BinCollection[]> {
    const id = String(address.uprn).trim();
    if (!/^\d+$/.test(id)) throw new Error(`${TAG}: invalid property id`);
    const session = new CreateSession();
    await session.open();
    const json = await session.trigger('address_selected', { selected: id });
    const url = json.response ? json.response.url : undefined;
    if (!url) throw new Error(`${TAG}: no results link for address`);
    const target = new URL(url, ORIGIN);
    if (target.origin !== ORIGIN) throw new Error(`${TAG}: results link on unexpected host`);
    return parseSevenoaksCollections(await session.results(target.toString()));
  },
};

export { GSS_CODE as SEVENOAKS_GSS_CODE };
