/**
 * Cheltenham Borough Council bin day adapter.
 * GSS: E07000078
 *
 * "Check your collection day" links to a Netcall Create (oncreate.app) page,
 * cheltenham-host01.oncreate.app/w/webpage/collection-lookup. Every request
 * below is what the page's own scripts send; one cookie jar per lookup.
 *
 *   load   GET the page with X-Requested-With → JSON { data: <html> } holding
 *          the CSRF value, webpage_token, and the search form's form_check,
 *          submission_token and per-render collection key.
 *
 *   lookupAddresses
 *     load, then POST ?…&widget_action=fragment_action with
 *     fragment_action=handle_event, code_action=search,
 *     code_params={"search_item": postcode} on the address picker fragment
 *       → JSON { result: "success", response: { text: <count>,
 *                options: [{ id, summary_address }] } }
 *     A postcode with nothing returns one option with an empty id
 *     ("No Addresses Found"). The id is the property's Create record id.
 *
 *   getCollections
 *     1. load, then submit the search form with the record id
 *          → the property row, carrying a "Search for bin collection dates"
 *            link: ?do_action=trigger_event&action_record_id=<id>&event_to_trigger=…
 *     2. GET that link (302). The event pulls the property's containers from
 *        the waste system and stores them as container records in Create.
 *     3. load and submit the search again → a container table, one row per
 *        container: name, type, last and next collection date (dd/mm/yyyy).
 *
 * Step 2 stores container records on the council's side on every schedule
 * lookup (the same as a resident pressing the button). Hence WRITES_ON_LOOKUP.
 */

import type { BinAdapter } from './base';
import type { BinAddress, BinCollection } from '../types';
import {
  BROWSER_UA,
  assertNotBlocked,
  dedupeCollections,
  inferColour,
  normalisePostcode,
  parseUkDate,
} from '../parsing';
import { decodeHtmlText, londonToday } from './_localgov-strict';

/** Fetching a schedule triggers an event that stores records (see header). */
export const WRITES_ON_LOOKUP = true;

export const CHELTENHAM_GSS_CODE = 'E07000078';
const ORIGIN = 'https://cheltenham-host01.oncreate.app';
const PAGE_PATH = '/w/webpage/collection-lookup';
const PAGE_ID = 'PAG0000686GBCNH1';
const SEARCH_GROUP_ID = 'PWG0002596GBCNH1';
const SEARCH_CELL_ID = 'PCL0005127GBCNH1';
const ADDRESS_FRAGMENT_ID = 'PCF0019732GBCNH1';
const NEXT_BUTTON_FRAGMENT_ID = 'PCF0016614GBCNH1';
const EVENT_ID = 'EVE0001143GBCNH1';
const CONTAINER_OBJECT_ID = 'OBJ0000370GBCNH1';
const CONTAINER_NAME_FRAGMENT = 'PCF0019702GBCNH1';
const CONTAINER_TYPE_FRAGMENT = 'PCF0019703GBCNH1';
const CONTAINER_NEXT_FRAGMENT = 'PCF0019810GBCNH1';
const NAME = 'Cheltenham';
const TIMEOUT_MS = 20_000;

interface AddressOption { id?: string | number | null; summary_address?: string | null }
interface SearchEventResponse {
  result?: string;
  response?: { text?: number | string; options?: AddressOption[] } | false;
}

export interface CheltenhamPageState {
  csrf: string;
  webpageToken: string;
  formCheck: string;
  submissionToken: string;
  collectionKey: string;
}

// ── Parsing (exported for tests) ──────────────────────────────────────────────

function decodeAttr(s: string): string {
  return s.replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#0?39;/g, "'");
}

export function parseCheltenhamPageState(html: string): CheltenhamPageState {
  const csrf = /var CSRF = '([0-9a-f]+)'/.exec(html)?.[1];
  const webpageToken = /webpage_token=([0-9a-f]+)/.exec(html)?.[1];
  const formCheck = /name="form_check" value="([0-9a-f]+)"/.exec(html)?.[1];
  const submissionToken = /name="submission_token" value="([0-9a-f]+)"/.exec(html)?.[1];
  const collectionKey = new RegExp(`\\[${SEARCH_CELL_ID}\\]\\[search\\]\\[(C_[0-9a-f]+)\\]`).exec(html)?.[1];
  if (!csrf || !webpageToken || !formCheck || !submissionToken || !collectionKey) {
    throw new Error(`${NAME}: unexpected lookup page (form tokens missing)`);
  }
  return { csrf, webpageToken, formCheck, submissionToken, collectionKey };
}

export function parseCheltenhamAddresses(json: SearchEventResponse, postcode: string): BinAddress[] {
  if (json.result !== 'success') throw new Error(`${NAME}: address search failed`);
  const resp = json.response;
  if (resp === false) return [];
  if (!resp || !Array.isArray(resp.options)) throw new Error(`${NAME}: address search returned no option list`);
  const out: BinAddress[] = [];
  const seen = new Set<string>();
  for (const o of resp.options) {
    const id = o.id === null || o.id === undefined ? '' : String(o.id).trim();
    const display = decodeHtmlText(o.summary_address ?? '');
    if (!/^\d+$/.test(id) || !display || seen.has(id)) continue;
    seen.add(id);
    out.push({ uprn: id, display, postcode });
  }
  return out;
}

/** The "Search for bin collection dates" link for this record, if present. */
export function findTriggerLink(html: string, recordId: string): string | null {
  for (const m of html.matchAll(/href="([^"]*do_action=trigger_event[^"]*)"/g)) {
    const href = decodeAttr(m[1]);
    const url = new URL(href, ORIGIN);
    if (url.origin !== ORIGIN) continue;
    if (url.searchParams.get('action_record_id') !== recordId) continue;
    if (url.searchParams.get('event_to_trigger') !== EVENT_ID) continue;
    return url.toString();
  }
  return null;
}

function streamFor(name: string, type: string): BinCollection['bin_type'] {
  // The container type ("Garden waste bin", "Plastic bags and wrapping") is the
  // reliable field; names can mislead ("Garden Plastic Bag" is plastic film).
  const byType = type ? classify(type) : 'other';
  return byType !== 'other' ? byType : classify(name);
}

function classify(text: string): BinCollection['bin_type'] {
  if (/garden/i.test(text)) return 'garden';
  if (/food/i.test(text)) return 'food';
  if (/refuse|residual|rubbish|general/i.test(text)) return 'general';
  if (/recycl|card|paper|plastic|glass|box|bag/i.test(text)) return 'recycling';
  return 'other';
}

/** Container rows from the results page; past dates dropped. */
export function parseCheltenhamCollections(html: string, now: Date = new Date()): BinCollection[] {
  if (!html.includes(CONTAINER_OBJECT_ID)) throw new Error(`${NAME}: unexpected results page (no container table)`);
  const today = londonToday(now);
  const out: BinCollection[] = [];
  const rowRe = new RegExp(`<tr\\b[^>]*data-base_object_id="${CONTAINER_OBJECT_ID}"[^>]*>([\\s\\S]*?)</tr>`, 'g');
  for (const row of html.matchAll(rowRe)) {
    const values = new Map<string, string>();
    for (const f of row[1].matchAll(/data-fragment_id="(PCF\w+)"[^>]*?data-current_value="([^"]*)"/g)) {
      values.set(f[1], decodeHtmlText(f[2]));
    }
    const next = values.get(CONTAINER_NEXT_FRAGMENT);
    if (!next) continue;
    const date = parseUkDate(next);
    if (!date || date < today) continue;
    const name = values.get(CONTAINER_NAME_FRAGMENT) ?? '';
    const type = values.get(CONTAINER_TYPE_FRAGMENT) ?? '';
    out.push({
      bin_type: streamFor(name, type),
      date,
      // Only literal colour words; stream words would guess colours.
      colour: inferColour(`${name} ${type}`.replace(/refuse|recycl\w*|garden|food|card\w*|paper|general|rubbish|residual/gi, ' ')),
      frequency: 'unknown',
      notes: type || name || undefined,
    });
  }
  return mergeSameDay(out).sort((a, b) => a.date.localeCompare(b.date));
}

/** One entry per date and stream; several containers (box, bag) share notes. */
function mergeSameDay(items: BinCollection[]): BinCollection[] {
  const byKey = new Map<string, BinCollection>();
  for (const c of items) {
    const key = `${c.date}|${c.bin_type}`;
    const seen = byKey.get(key);
    if (!seen) {
      byKey.set(key, { ...c });
    } else if (c.notes && !(seen.notes ?? '').split(' / ').includes(c.notes)) {
      seen.notes = seen.notes ? `${seen.notes} / ${c.notes}` : c.notes;
    }
  }
  return dedupeCollections([...byKey.values()]);
}

// ── HTTP session ─────────────────────────────────────────────────────────────

class CreateSession {
  private cookies = new Map<string, string>();

  private absorb(res: Response): void {
    const list = typeof res.headers.getSetCookie === 'function' ? res.headers.getSetCookie() : [];
    for (const c of list) {
      const kv = c.split(';')[0];
      const i = kv.indexOf('=');
      if (i > 0) this.cookies.set(kv.slice(0, i).trim(), kv.slice(i + 1).trim());
    }
  }

  private headers(extra: Record<string, string> = {}): Record<string, string> {
    const h: Record<string, string> = {
      'User-Agent': BROWSER_UA,
      'X-Requested-With': 'XMLHttpRequest',
      Accept: 'application/json, text/javascript, */*; q=0.01',
      ...extra,
    };
    if (this.cookies.size) h.Cookie = [...this.cookies].map(([k, v]) => `${k}=${v}`).join('; ');
    return h;
  }

  private async send(url: string, form?: URLSearchParams): Promise<{ res: Response | null; body: string | null }> {
    try {
      const res = await fetch(url, {
        method: form ? 'POST' : 'GET',
        headers: this.headers(form ? { 'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8' } : {}),
        body: form ? form.toString() : undefined,
        redirect: 'manual',
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
      this.absorb(res);
      return { res, body: await res.text() };
    } catch {
      return { res: null, body: null };
    }
  }

  private static parseJson<T>(body: string | null, what: string): T {
    try {
      return JSON.parse(body ?? '') as T;
    } catch {
      throw new Error(`${NAME}: ${what} returned an unexpected response`);
    }
  }

  private pageUrl(state: CheltenhamPageState, extra: Record<string, string> = {}): string {
    const params = new URLSearchParams({ webpage_subpage_id: PAGE_ID, webpage_token: state.webpageToken, ...extra });
    return `${ORIGIN}${PAGE_PATH}?${params}`;
  }

  /** The page's HTML (JSON-wrapped) and the form state in it. */
  async load(): Promise<CheltenhamPageState> {
    const { res, body } = await this.send(`${ORIGIN}${PAGE_PATH}`);
    assertNotBlocked(res, body, NAME);
    if (!res!.ok) throw new Error(`${NAME}: lookup page HTTP ${res!.status}`);
    const json = CreateSession.parseJson<{ data?: unknown }>(body, 'lookup page');
    if (typeof json.data !== 'string') throw new Error(`${NAME}: lookup page returned no content`);
    return parseCheltenhamPageState(json.data);
  }

  async searchPostcode(state: CheltenhamPageState, postcode: string): Promise<SearchEventResponse> {
    const form = new URLSearchParams({
      code_action: 'search',
      code_params: JSON.stringify({ search_item: postcode }),
      fragment_action: 'handle_event',
      fragment_id: ADDRESS_FRAGMENT_ID,
      fragment_collection_class: 'search',
      fragment_collection_editable_values: '{}',
      fragment_collection_record_id: '',
      action_cell_id: SEARCH_CELL_ID,
      action_page_id: PAGE_ID,
      _session_storage: '{}',
      form_check_ajax: state.csrf,
    });
    const { res, body } = await this.send(this.pageUrl(state, { widget_action: 'fragment_action' }), form);
    assertNotBlocked(res, body, NAME);
    if (!res!.ok) throw new Error(`${NAME}: address search HTTP ${res!.status}`);
    return CreateSession.parseJson<SearchEventResponse>(body, 'address search');
  }

  /** Submit the search form for one property record; returns the results HTML. */
  async submitProperty(state: CheltenhamPageState, recordId: string): Promise<string> {
    const prefix = `payload[${PAGE_ID}][${SEARCH_GROUP_ID}][${SEARCH_CELL_ID}][search][${state.collectionKey}]`;
    const form = new URLSearchParams({
      form_check: state.formCheck,
      submitted_page_storage_key: `/${PAGE_PATH.replace(/^\//, '')}`,
      submitted_page_id: PAGE_ID,
      submitted_widget_group_id: SEARCH_GROUP_ID,
      submitted_widget_group_type: 'search',
      submission_token: state.submissionToken,
      [`${prefix}[${ADDRESS_FRAGMENT_ID}]`]: recordId,
      [`${prefix}[${NEXT_BUTTON_FRAGMENT_ID}]`]: 'Next',
    });
    const { res, body } = await this.send(this.pageUrl(state), form);
    assertNotBlocked(res, body, NAME);
    if (!res!.ok) throw new Error(`${NAME}: property search HTTP ${res!.status}`);
    const json = CreateSession.parseJson<{ data?: unknown }>(body, 'property search');
    if (typeof json.data !== 'string') throw new Error(`${NAME}: property search returned no content`);
    return json.data;
  }

  async trigger(url: string): Promise<void> {
    const { res, body } = await this.send(url);
    assertNotBlocked(res, body, NAME);
    if (!res!.ok && !(res!.status >= 300 && res!.status < 400)) {
      throw new Error(`${NAME}: collection refresh HTTP ${res!.status}`);
    }
  }
}

export const cheltenhamAdapter: BinAdapter = {
  async lookupAddresses(rawPostcode: string): Promise<BinAddress[]> {
    const postcode = normalisePostcode(rawPostcode);
    const session = new CreateSession();
    const state = await session.load();
    return parseCheltenhamAddresses(await session.searchPostcode(state, postcode), postcode);
  },

  async getCollections(address: BinAddress): Promise<BinCollection[]> {
    const id = String(address.uprn).trim();
    if (!/^\d+$/.test(id)) throw new Error(`${NAME}: invalid property id`);
    const session = new CreateSession();
    const first = await session.submitProperty(await session.load(), id);
    const link = findTriggerLink(first, id);
    if (!link) throw new Error(`${NAME}: property not found in lookup`);
    await session.trigger(link);
    const results = await session.submitProperty(await session.load(), id);
    return parseCheltenhamCollections(results);
  },
};
