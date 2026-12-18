/**
 * North Norfolk District Council bin day adapter.
 * GSS: E07000147
 *
 * The council's "View bin collections days" page links to an X-Forms journey
 * at forms.north-norfolk.gov.uk/xforms/Launch/New/BinDaysJourney (ASP.NET,
 * antiforgery token plus session cookie).
 *
 * Addresses come from the journey's own JSON address search, which needs no
 * session:
 *   GET /xforms/AddressSearch/GetAddressList?postcode={pc}&localSearch=True
 *     → [{ text, value }] where value is the UPRN ("0" is the placeholder)
 *
 * Collections walk the journey with a small cookie jar:
 *   1. GET  Launch/New/BinDaysJourney → landing page (token, "I confirm")
 *   2. POST the landing page with Confirm=true → address step
 *   3. GET  AddressSearch/GetAddressForUprn?uprn=… → USRN, town, postcode
 *   4. POST the address step with the chosen UPRN → BinDays page, one <li>
 *      per bin: "Your next Green bin collection is <strong>Wednesday
 *      23 December</strong>"
 *
 * Only the next published date for each bin is shown. The journey is a
 * read-only lookup: nothing is submitted at the end, the BinDays page only
 * offers Back and Exit.
 */

import { load } from 'cheerio';
import type { BinAdapter } from './base';
import type { BinAddress, BinCollection } from '../types';
import {
  BROWSER_UA,
  assertNotBlocked,
  dedupeCollections,
  normalisePostcode,
  parseNextWeekday,
  redactUrl,
} from '../parsing';
import { londonToday } from './_localgov-strict';

const ORIGIN = 'https://forms.north-norfolk.gov.uk';
const LAUNCH_URL = `${ORIGIN}/xforms/Launch/New/BinDaysJourney`;
const TAG = 'North Norfolk';
const TIMEOUT_MS = 20_000;

interface NnAddressItem {
  text?: string;
  value?: string;
  disabled?: boolean;
}

interface NnUprnDetail {
  bS7666USRN?: string | number | null;
  townName?: string | null;
  postTown?: string | null;
  postcode?: string | null;
}

function clean(s: string): string {
  return s.replace(/\s+/g, ' ').trim();
}

export function nnItemsToAddresses(items: unknown, postcode: string): BinAddress[] {
  if (!Array.isArray(items)) throw new Error(`${TAG} bins: unexpected address list`);
  const tail = new RegExp(`,?\\s*${postcode.replace(/\s+/g, '\\s*')}\\s*$`, 'i');
  const seen = new Set<string>();
  const out: BinAddress[] = [];
  for (const it of items as NnAddressItem[]) {
    const uprn = String(it?.value ?? '').trim();
    if (it?.disabled || !/^\d{4,13}$/.test(uprn) || seen.has(uprn)) continue;
    const display = clean(String(it.text ?? '')).replace(tail, '').trim();
    if (!display) continue;
    seen.add(uprn);
    out.push({ uprn, display, postcode });
  }
  return out;
}

/** All named form controls of the journey form with their default values. */
export function readJourneyForm(html: string): Record<string, string> {
  const $ = load(html);
  const form = $('form[method="post"]').filter((_, f) => $(f).find('input[name="__RequestVerificationToken"]').length > 0).first();
  if (!form.length) throw new Error(`${TAG} bins: journey form not found`);
  const fields: Record<string, string> = {};
  form.find('input[name], textarea[name], select[name]').each((_, el) => {
    const name = $(el).attr('name')!;
    const type = ($(el).attr('type') ?? 'text').toLowerCase();
    if (['submit', 'button', 'checkbox', 'radio', 'file', 'image'].includes(type)) return;
    if (name in fields) return;
    fields[name] = el.tagName === 'textarea' ? $(el).text() : $(el).attr('value') ?? '';
  });
  if (!fields.__RequestVerificationToken) throw new Error(`${TAG} bins: journey token missing`);
  return fields;
}

function binTypeFor(text: string): BinCollection['bin_type'] {
  if (/food/i.test(text)) return 'food';
  if (/garden|brown bin/i.test(text)) return 'garden';
  if (/recycl|green bin/i.test(text)) return 'recycling';
  if (/grey bin|black bin|waste|refuse|rubbish/i.test(text)) return 'general';
  return 'other';
}

function colourFor(name: string): string {
  const m = /\b(green|grey|gray|brown|black|blue)\b/i.exec(name);
  return m ? m[1].toLowerCase().replace('gray', 'grey') : 'unknown';
}

/** Parse the BinDays page into upcoming collections. */
export function parseNnBinDays(html: string, now: Date = new Date()): BinCollection[] {
  const $ = load(html);
  if (!/bin collection details/i.test($('main').text() || $.text())) {
    throw new Error(`${TAG} bins: unexpected bin days page`);
  }
  const today = londonToday(now);
  const out: BinCollection[] = [];
  $('main li').each((_, li) => {
    const text = clean($(li).text());
    const m = /your next (.+?) collection is\s+(.+)$/i.exec(text);
    if (!m) return;
    const name = clean($(li).find('span').first().text()) || m[1];
    const strongs = $(li).find('strong');
    const raw = clean(strongs.last().text()) || m[2];
    const date = parseNextWeekday(raw, now);
    if (!date || date < today) return;
    const bin_type = binTypeFor(`${name} ${text}`);
    out.push({
      bin_type,
      date,
      colour: colourFor(name),
      frequency: 'unknown',
      dateSource: 'council',
      notes: name,
    });
  });
  if (!out.length && !$('main li').length && !/unable to find upcoming/i.test($('main').text())) {
    throw new Error(`${TAG} bins: no bin list on bin days page`);
  }
  return dedupeCollections(out).sort((a, b) => a.date.localeCompare(b.date));
}

/** A tiny cookie-carrying client for one journey. */
class JourneySession {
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

  /** Fetch, following redirects by hand so each hop's cookies are kept. */
  async send(url: string, init: RequestInit = {}, hops = 0): Promise<{ url: string; body: string }> {
    let res: Response | null = null;
    try {
      res = await fetch(url, {
        ...init,
        headers: this.headers((init.headers as Record<string, string>) ?? {}),
        redirect: 'manual',
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
    } catch {
      res = null;
    }
    const isRedirect = !!res && res.status >= 300 && res.status < 400;
    const body = res && !isRedirect ? await res.text() : null;
    assertNotBlocked(res, body, TAG);
    this.remember(res!);
    if (isRedirect) {
      if (hops >= 6) throw new Error(`${TAG} bins: too many redirects`);
      await res!.body?.cancel();
      const next = new URL(res!.headers.get('location') || url, url).toString();
      return this.send(next, {}, hops + 1);
    }
    if (!res!.ok || body === null) throw new Error(`${TAG} bins HTTP ${res!.status} (${redactUrl(url)})`);
    return { url: res!.url || url, body };
  }

  async post(url: string, fields: Record<string, string>): Promise<{ url: string; body: string }> {
    return this.send(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Referer: url },
      body: new URLSearchParams(fields).toString(),
    });
  }
}

function parseJson(body: string): unknown {
  try {
    return JSON.parse(body);
  } catch {
    throw new Error(`${TAG} bins: address search reply was not JSON`);
  }
}

export const northNorfolkAdapter: BinAdapter = {
  async lookupAddresses(postcode: string): Promise<BinAddress[]> {
    const pc = normalisePostcode(postcode);
    const { body } = await new JourneySession().send(
      `${ORIGIN}/xforms/AddressSearch/GetAddressList?postcode=${encodeURIComponent(pc)}&localSearch=True`,
      { headers: { Accept: 'application/json' } },
    );
    return nnItemsToAddresses(parseJson(body), pc);
  },

  async getCollections(address: BinAddress): Promise<BinCollection[]> {
    if (!/^\d{4,13}$/.test(address.uprn)) throw new Error(`${TAG} bins: invalid UPRN`);
    const pc = normalisePostcode(address.postcode);
    const s = new JourneySession();

    const landing = await s.send(LAUNCH_URL);
    const start = readJourneyForm(landing.body);
    const step = await s.post(landing.url, { ...start, Confirm: 'true', IsDirty: 'True' });
    if (!/name="GisUprn"/.test(step.body)) throw new Error(`${TAG} bins: address step not reached`);
    const form = readJourneyForm(step.body);

    const detailRes = await s.send(
      `${ORIGIN}/xforms/AddressSearch/GetAddressForUprn?uprn=${encodeURIComponent(address.uprn)}&localAddress=True`,
      { headers: { Accept: 'application/json' } },
    );
    const detail = (parseJson(detailRes.body) ?? {}) as NnUprnDetail;

    const result = await s.post(step.url, {
      ...form,
      SearchPostcode: pc,
      Address: address.uprn,
      GisUprn: address.uprn,
      GisUsrn: detail.bS7666USRN != null ? String(detail.bS7666USRN) : '',
      GisTownName: detail.townName ?? '',
      GisPostTown: detail.postTown ?? '',
      GisPostCode: detail.postcode ?? pc,
      GisAddress: address.display.replace(/, /g, ',\n'),
      IsDirty: 'True',
    });
    return parseNnBinDays(result.body);
  },
};
