/**
 * New Forest District Council bin day adapter.
 * GSS: E07000091
 *
 * The council's "Find my bin day" link goes to an Ebase form on a separate
 * host, forms.newforest.gov.uk, which answers plain requests. It is a
 * server-side form flow held in a JSESSIONID cookie:
 *
 *   1. GET  /ufs/FIND_MY_BIN_BAR.eb               → form "RW" with a postcode field
 *   2. POST the form with the postcode and its Submit button
 *      → the same form with an address <select> (option values are UPRNs), or
 *        "Postcode does not exist" for an unknown postcode
 *   3. POST again with the chosen UPRN and the Submit button
 *      → "Upcoming collection dates" cards (container type, next date, and a
 *        description such as "Black-lid rubbish bin (fortnightly)") and a
 *        "Future collections" table of (date, container type) rows.
 *
 * Ebase posts every named form field; its hidden "fake action" inputs
 * (those with data-ebv-value) are left out so only the pressed button fires.
 * Dates are written "Tuesday December 22, 2026".
 */

import type { BinAdapter } from './base';
import type { BinAddress, BinCollection } from '../types';
import {
  BROWSER_UA,
  assertNotBlocked,
  dedupeCollections,
  normalisePostcode,
} from '../parsing';
import { decodeEntities, londonToday, stripTags } from './_devon-address-finder';

const GSS_CODE = 'E07000091';
const FORM_URL = 'https://forms.newforest.gov.uk/ufs/FIND_MY_BIN_BAR.eb';
const TIMEOUT_MS = 20_000;

const MONTHS: Record<string, number> = {
  january: 1, february: 2, march: 3, april: 4, may: 5, june: 6,
  july: 7, august: 8, september: 9, october: 10, november: 11, december: 12,
};

/** "Tuesday December 22, 2026" → "2026-12-22". */
export function parseNewForestDate(raw: string): string | null {
  const m = /([A-Za-z]+)\s+(\d{1,2}),?\s+(\d{4})/.exec(raw);
  if (!m) return null;
  const month = MONTHS[m[1].toLowerCase()];
  if (!month) return null;
  const day = Number(m[2]);
  const d = new Date(Date.UTC(Number(m[3]), month - 1, day));
  if (d.getUTCMonth() !== month - 1) return null;
  return `${m[3]}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

interface EbaseForm {
  action: string;
  fields: URLSearchParams;
}

function attr(tag: string, name: string): string | undefined {
  const m = new RegExp(`\\s${name}="([^"]*)"`, 'i').exec(tag);
  return m ? decodeEntities(m[1]) : undefined;
}

/** Read form "RW": its action and every field a browser would post. */
export function readEbaseForm(html: string, baseUrl: string): EbaseForm {
  const formTag = /<form\b[^>]*\sname="RW"[^>]*>/i.exec(html)?.[0];
  const action = formTag ? attr(formTag, 'action') : undefined;
  if (!action) throw new Error('New Forest form: no form on page');
  const fields = new URLSearchParams();
  for (const m of html.matchAll(/<input\b[^>]*>/gi)) {
    const tag = m[0];
    const name = attr(tag, 'name');
    if (!name) continue;
    const type = (attr(tag, 'type') ?? 'text').toLowerCase();
    if (type === 'submit' || type === 'button') continue;
    if (/\sdata-ebv-value="/i.test(tag)) continue;
    fields.set(name, attr(tag, 'value') ?? '');
  }
  return { action: new URL(action, baseUrl).toString(), fields };
}

/** Name of the submit button whose label is exactly `label`. */
function submitNamed(html: string, label: string): string | null {
  for (const m of html.matchAll(/<input\b[^>]*>/gi)) {
    const tag = m[0];
    if ((attr(tag, 'type') ?? '').toLowerCase() !== 'submit') continue;
    if ((attr(tag, 'value') ?? '').trim() === label) return attr(tag, 'name') ?? null;
  }
  return null;
}

export function parseNewForestAddresses(html: string, postcode: string): BinAddress[] {
  const select = /<select\b[^>]*>([\s\S]*?)<\/select>/i.exec(html);
  if (!select) return [];
  const out: BinAddress[] = [];
  const seen = new Set<string>();
  for (const m of select[1].matchAll(/<option\b[^>]*value="(\d+)"[^>]*>([\s\S]*?)<\/option>/gi)) {
    const uprn = m[1];
    if (seen.has(uprn)) continue;
    seen.add(uprn);
    out.push({ uprn, display: stripTags(m[2]), postcode });
  }
  return out;
}

function classify(container: string, description: string): Pick<BinCollection, 'bin_type' | 'colour' | 'frequency'> {
  const text = `${container} ${description}`.toLowerCase();
  let bin_type: BinCollection['bin_type'] = 'other';
  if (/food/.test(text)) bin_type = 'food';
  else if (/garden/.test(text)) bin_type = 'garden';
  else if (/glass/.test(text)) bin_type = 'glass';
  else if (/recycl/.test(text)) bin_type = 'recycling';
  else if (/general|rubbish|refuse|residual/.test(text)) bin_type = 'general';

  const lid = /\b(black|green|brown|blue|grey|purple|red)[-\s]lid/i.exec(description)?.[1]
    ?? /^\s*(black|green|brown|blue|grey|purple|red)\b/i.exec(description)?.[1];
  const colour = lid ? lid.toLowerCase() : 'unknown';

  const freqText = /\(([^)]*)\)/.exec(description)?.[1]?.toLowerCase() ?? '';
  const frequency: BinCollection['frequency'] = /\b(?:4|four|3|three)\s*-?\s*weekly/.test(freqText)
    ? 'unknown'
    : /fortnight|2\s*-?\s*weekly/.test(freqText)
      ? 'fortnightly'
      : /weekly/.test(freqText)
        ? 'weekly'
        : 'unknown';
  return { bin_type, colour, frequency };
}

/** Parse the results page: future table plus the per-container descriptions. */
export function parseNewForestCollections(html: string, now: Date = new Date()): BinCollection[] {
  const today = londonToday(now);

  // Container type → description, from the "Upcoming collection dates" cards.
  const described = new Map<string, string>();
  for (const row of html.split(/class="[^"]*repeaterRow[^"]*"/i).slice(1)) {
    const values = new Map<string, string>();
    for (const m of row.matchAll(/<label\b[^>]*>([^<]*)<\/label>\s*<div\b[^>]*>\s*<div\b[^>]*>([^<]*)<\/div>/gi)) {
      values.set(stripTags(m[1]).toLowerCase(), stripTags(m[2]));
    }
    const container = values.get('container type');
    const description = values.get('schedule text');
    if (container && description) described.set(container.toLowerCase(), description);
  }

  const out: BinCollection[] = [];
  const add = (dateText: string, container: string) => {
    const date = parseNewForestDate(dateText);
    if (!date || date < today || !container) return;
    const description = described.get(container.toLowerCase()) ?? '';
    out.push({
      ...classify(container, description),
      date,
      notes: description ? description.replace(/\s*\([^)]*\)\s*$/, '') : container,
    });
  };

  for (const row of html.split(/class="[^"]*tableRow[^"]*"/i).slice(1)) {
    const cell = (header: string) => {
      const m = new RegExp(
        `data-eb-colheader="${header}"[\\s\\S]*?EditorInput[^"]*"[^>]*>([^<]*)<`, 'i',
      ).exec(row);
      return m ? stripTags(m[1]) : '';
    };
    add(cell('Collection date'), cell('Container type'));
  }

  // Fall back to the cards if the table is missing.
  if (!out.length) {
    for (const row of html.split(/class="[^"]*repeaterRow[^"]*"/i).slice(1)) {
      const values = new Map<string, string>();
      for (const m of row.matchAll(/<label\b[^>]*>([^<]*)<\/label>\s*<div\b[^>]*>\s*<div\b[^>]*>([^<]*)<\/div>/gi)) {
        values.set(stripTags(m[1]).toLowerCase(), stripTags(m[2]));
      }
      add(values.get('collection date') ?? '', values.get('container type') ?? '');
    }
  }

  return dedupeCollections(out).sort((a, b) => a.date.localeCompare(b.date));
}

/** One Ebase session: a small cookie jar plus manual redirect handling. */
class EbaseSession {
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

  /** Fetch, following up to five redirects with GET. Returns null on network failure. */
  async request(
    url: string,
    init: { method?: string; body?: string } = {},
  ): Promise<{ res: Response | null; url: string; body: string | null }> {
    let current = url;
    let method = init.method ?? 'GET';
    let body = init.body;
    for (let hop = 0; hop < 6; hop++) {
      let res: Response;
      try {
        res = await fetch(current, {
          method,
          body,
          headers: this.headers(
            body ? { 'Content-Type': 'application/x-www-form-urlencoded', Referer: current } : {},
          ),
          redirect: 'manual',
          signal: AbortSignal.timeout(TIMEOUT_MS),
        });
      } catch {
        return { res: null, url: current, body: null };
      }
      this.remember(res);
      const loc = res.headers.get('location');
      if (res.status >= 300 && res.status < 400 && loc) {
        current = new URL(loc, current).toString();
        method = 'GET';
        body = undefined;
        continue;
      }
      return { res, url: current, body: await res.text() };
    }
    throw new Error('New Forest form: too many redirects');
  }
}

async function searchPostcode(session: EbaseSession, postcode: string): Promise<{ html: string; url: string }> {
  const start = await session.request(FORM_URL);
  assertNotBlocked(start.res, start.body, 'New Forest');
  if (!start.res!.ok) throw new Error(`New Forest form HTTP ${start.res!.status}`);
  const html = start.body ?? '';
  const form = readEbaseForm(html, start.url);
  const input = /<input\b[^>]*\stype="text"[^>]*>/i.exec(html)?.[0];
  const inputName = input ? attr(input, 'name') : undefined;
  const button = submitNamed(html, 'Submit');
  if (!inputName || !button) throw new Error('New Forest form: postcode field not found');
  form.fields.set(inputName, postcode);
  form.fields.set(button, 'Submit');

  const results = await session.request(form.action, { method: 'POST', body: form.fields.toString() });
  assertNotBlocked(results.res, results.body, 'New Forest');
  if (!results.res!.ok) throw new Error(`New Forest form HTTP ${results.res!.status}`);
  return { html: results.body ?? '', url: results.url };
}

function isUnknownPostcode(html: string): boolean {
  return /postcode does not exist|no addresses? (?:were |was )?found/i.test(stripTags(html));
}

export const newForestAdapter: BinAdapter = {
  async lookupAddresses(rawPostcode: string): Promise<BinAddress[]> {
    const postcode = normalisePostcode(rawPostcode);
    const { html } = await searchPostcode(new EbaseSession(), postcode);
    if (/<select\b/i.test(html)) return parseNewForestAddresses(html, postcode);
    if (isUnknownPostcode(html)) return [];
    throw new Error('New Forest: address search returned an unexpected page');
  },

  async getCollections(address: BinAddress): Promise<BinCollection[]> {
    const postcode = normalisePostcode(address.postcode);
    const session = new EbaseSession();
    const search = await searchPostcode(session, postcode);
    const selectName = /<select\b[^>]*\sname="([^"]+)"/i.exec(search.html)?.[1];
    const button = submitNamed(search.html, 'Submit');
    if (!selectName || !button) throw new Error('New Forest form: address list not found');
    const form = readEbaseForm(search.html, search.url);
    form.fields.set(decodeEntities(selectName), address.uprn);
    form.fields.set(button, 'Submit');

    const page = await session.request(form.action, { method: 'POST', body: form.fields.toString() });
    if (!page.res || !page.res.ok) {
      throw new Error(`New Forest schedule HTTP ${page.res?.status ?? 'no response'}`);
    }
    const html = page.body ?? '';
    if (!/Future collections|Upcoming collection dates/i.test(html)) {
      throw new Error('New Forest schedule: unexpected page');
    }
    return parseNewForestCollections(html);
  },
};

export { GSS_CODE as NEW_FOREST_GSS_CODE };
