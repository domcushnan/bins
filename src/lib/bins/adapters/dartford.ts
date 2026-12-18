/**
 * Dartford Borough Council bin day adapter.
 * GSS: E07000107
 *
 * The council's "check your collection day" link goes to an Ebase e-form on
 * windmz.dartford.gov.uk (WS_CHECK_COLLECTIONS.eb). It is server-rendered and
 * keeps its state in the session cookie plus an `ebz` form-session token in
 * the action URL, so each lookup runs its own small cookie jar:
 *
 *   1. GET  /ufs/WS_CHECK_COLLECTIONS.eb → 302 to the form page: hidden inputs,
 *           a postcode text input and a "Find" submit button
 *   2. POST every hidden/text input, the postcode and Find=Find
 *           → 302 back to the form, now with an address <select>. Option values
 *             are the full address text (no UPRN until one is chosen)
 *   3. POST again with the chosen option plus the select's change-action
 *           hidden field set to "T" (what the page's script does on change)
 *           → the page gains a table: Collection Type | Day | Date | Round
 *
 * Because the address list carries no UPRN, addresses get a stable key made
 * from a hash of the option text ("dfd-…"), and getCollections repeats the
 * search and picks the option with that hash. Ebase shows a "form saved"
 * notice, but that is its own session state; nothing is filed with the
 * council.
 */

import { createHash } from 'crypto';
import { load } from 'cheerio';
import type { BinAdapter } from './base';
import type { BinAddress, BinCollection } from '../types';
import {
  BROWSER_UA,
  assertNotBlocked,
  dedupeCollections,
  normalisePostcode,
  parseUkDate,
  redactUrl,
} from '../parsing';
import { londonToday } from './_localgov-strict';

const GSS_CODE = 'E07000107';
const FORM_URL = 'https://windmz.dartford.gov.uk/ufs/WS_CHECK_COLLECTIONS.eb';
const TAG = 'Dartford';
const TIMEOUT_MS = 20_000;
const KEY_PREFIX = 'dfd-';

export interface EbasePage {
  action: string;
  fields: Array<[string, string]>;
  postcodeField: string | null;
  findButton: { name: string; value: string } | null;
  select: { name: string; changeAction: string | null; options: string[] } | null;
  html: string;
}

/** Read the Ebase form. Throws when the page carries no form. */
export function parseEbasePage(html: string, pageUrl: string): EbasePage {
  const $ = load(html);
  const form = $('form[name="RW"]').first().length ? $('form[name="RW"]').first() : $('form').first();
  const rawAction = form.attr('action');
  if (!form.length || !rawAction) throw new Error(`${TAG} bins: form not found on page`);
  const fields: Array<[string, string]> = [];
  let postcodeField: string | null = null;
  let findButton: EbasePage['findButton'] = null;
  form.find('input[name], select[name]').each((_, el) => {
    const name = $(el).attr('name')!;
    if (el.tagName === 'select') {
      fields.push([name, $(el).find('option[selected]').attr('value') ?? '']);
      return;
    }
    const type = ($(el).attr('type') ?? 'text').toLowerCase();
    if (type === 'submit') {
      const value = $(el).attr('value') ?? '';
      if (!findButton && /^find$/i.test(value.trim())) findButton = { name, value };
      return;
    }
    if (type !== 'hidden' && type !== 'text') return;
    fields.push([name, $(el).attr('value') ?? '']);
    if (type === 'text' && !postcodeField && /postcode/i.test(`${$(el).attr('title') ?? ''} ${$(el).attr('data-ebv-desc') ?? ''}`)) {
      postcodeField = name;
    }
  });
  const sel = form.find('select[name]').first();
  const select = sel.length
    ? {
        name: sel.attr('name')!,
        changeAction: sel.attr('data-ebv-changeaction') ?? null,
        options: sel.find('option').map((_, o) => $(o).attr('value') ?? '').get().filter(v => v.trim() !== ''),
      }
    : null;
  return { action: new URL(rawAction, pageUrl).toString(), fields, postcodeField, findButton, select, html };
}

export function dartfordKey(optionValue: string): string {
  const norm = optionValue.replace(/\s+/g, ' ').trim().toUpperCase();
  return KEY_PREFIX + createHash('sha256').update(norm).digest('hex').slice(0, 24);
}

export function dartfordAddresses(options: string[], postcode: string): BinAddress[] {
  const tail = new RegExp(`[,\\s]*${postcode.replace(/\s+/g, '\\s*')}\\s*$`, 'i');
  const seen = new Set<string>();
  const out: BinAddress[] = [];
  for (const value of options) {
    const uprn = dartfordKey(value);
    if (seen.has(uprn)) continue;
    const display = value.replace(/\s+/g, ' ').trim().replace(tail, '').trim();
    if (!display) continue;
    seen.add(uprn);
    out.push({ uprn, display, postcode });
  }
  return out;
}

function binTypeFor(type: string): BinCollection['bin_type'] {
  if (/food/i.test(type)) return 'food';
  if (/garden/i.test(type)) return 'garden';
  if (/recycl|paper|card/i.test(type)) return 'recycling';
  if (/glass/i.test(type)) return 'glass';
  if (/refuse|rubbish|general|residual/i.test(type)) return 'general';
  return 'other';
}

/** Parse the Collection Type | Day | Date | Round table. */
export function parseDartfordCollections(html: string, now: Date = new Date()): BinCollection[] {
  const $ = load(html);
  const typeCells = $('td[data-eb-colheader="Collection Type"]');
  if (!typeCells.length) {
    if (/Collection Type/.test($('th').text())) return [];
    throw new Error(`${TAG} bins: unexpected results page`);
  }
  const today = londonToday(now);
  const out: BinCollection[] = [];
  typeCells.each((_, cell) => {
    const row = $(cell).closest('tr');
    const type = $(cell).text().replace(/\s+/g, ' ').trim();
    const raw = row.find('td[data-eb-colheader="Date"]').text().trim();
    const date = parseUkDate(raw, now);
    if (!type || !date || date < today) return;
    const img = row.find('img').attr('src') ?? '';
    const colour = /\b(green|grey|gray|black|blue|brown|purple)[_\-\s]/i.exec(img)?.[1]?.toLowerCase().replace('gray', 'grey') ?? 'unknown';
    const bin_type = binTypeFor(type);
    out.push({
      bin_type,
      date,
      colour,
      frequency: bin_type === 'food' ? 'weekly' : 'fortnightly',
      notes: type.charAt(0) + type.slice(1).toLowerCase(),
    });
  });
  return dedupeCollections(out).sort((a, b) => a.date.localeCompare(b.date));
}

/** A tiny cookie-carrying client for one Ebase form session. */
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

  async send(url: string, init: RequestInit, guard: boolean, hops = 0): Promise<EbasePage> {
    let res: Response | null = null;
    try {
      res = await fetch(url, { ...init, redirect: 'manual', signal: AbortSignal.timeout(TIMEOUT_MS) });
    } catch {
      res = null;
    }
    const redirect = !!res && res.status >= 300 && res.status < 400;
    const body = res && !redirect ? await res.text() : null;
    if (guard || !res) assertNotBlocked(res, body, TAG);
    this.remember(res!);
    if (redirect && hops < 5) {
      await res!.body?.cancel();
      const next = new URL(res!.headers.get('location') || url, url).toString();
      return this.send(next, { method: 'GET', headers: this.headers() }, guard, hops + 1);
    }
    if (!res!.ok || body === null) throw new Error(`${TAG} bins HTTP ${res!.status} (${redactUrl(url)})`);
    return parseEbasePage(body, res!.url || url);
  }

  start(guard: boolean): Promise<EbasePage> {
    return this.send(FORM_URL, { headers: this.headers() }, guard);
  }

  post(page: EbasePage, overrides: Record<string, string>, guard: boolean): Promise<EbasePage> {
    // Keep the page's field order (as a browser would); overrides replace in place.
    const body = new URLSearchParams(page.fields);
    for (const [k, v] of Object.entries(overrides)) body.set(k, v);
    return this.send(page.action, {
      method: 'POST',
      headers: this.headers({ 'Content-Type': 'application/x-www-form-urlencoded', Referer: page.action }),
      body: body.toString(),
    }, guard);
  }
}

async function searchPostcode(session: EbaseSession, postcode: string, guard: boolean): Promise<EbasePage> {
  const start = await session.start(guard);
  if (!start.postcodeField || !start.findButton) throw new Error(`${TAG} bins: postcode field not found`);
  return session.post(start, {
    [start.postcodeField]: postcode,
    [start.findButton.name]: start.findButton.value,
  }, guard);
}

export const dartfordAdapter: BinAdapter = {
  async lookupAddresses(rawPostcode: string): Promise<BinAddress[]> {
    const postcode = normalisePostcode(rawPostcode);
    const page = await searchPostcode(new EbaseSession(), postcode, true);
    // The form re-renders without an address list when nothing matches.
    if (!page.select) {
      if (page.postcodeField) return [];
      throw new Error(`${TAG} bins: unexpected address page`);
    }
    return dartfordAddresses(page.select.options, postcode);
  },

  async getCollections(address: BinAddress): Promise<BinCollection[]> {
    if (!address.uprn.startsWith(KEY_PREFIX)) throw new Error(`${TAG}: unrecognised address key`);
    const postcode = normalisePostcode(address.postcode);
    const session = new EbaseSession();
    const page = await searchPostcode(session, postcode, false);
    const option = page.select?.options.find(o => dartfordKey(o) === address.uprn);
    if (!page.select || !option) throw new Error(`${TAG} bins: property not offered for its postcode`);
    const overrides: Record<string, string> = { [page.select.name]: option };
    if (page.select.changeAction) overrides[page.select.changeAction] = 'T';
    const result = await session.post(page, overrides, false);
    return parseDartfordCollections(result.html);
  },
};

export { GSS_CODE as DARTFORD_GSS_CODE };
