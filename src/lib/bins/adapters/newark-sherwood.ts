/**
 * Newark and Sherwood District Council bin day adapter.
 * GSS: E07000175
 *
 * The council runs a small ASP.NET WebForms app at
 * app.newark-sherwooddc.gov.uk/bincollection:
 *
 *   1. GET  /bincollection/          → __VIEWSTATE / __EVENTVALIDATION fields
 *   2. POST /bincollection/          → postback with the postcode; the result
 *      lists `collection.aspx?pid={uprn}` links, one per address
 *   3. GET  /bincollection/calendar?pid={uprn}
 *      → a table per month (`<th>December 2026</th>`) whose rows read
 *        "Silver recycling, Monday 21st"; the row class (bin_refuse,
 *        bin_recycle, bin_garden, bin_glass) names the stream.
 *
 * The calendar covers about a year, so it gives more dates than the
 * "upcoming collections" page.
 */

import type { BinAdapter } from './base';
import type { BinAddress, BinCollection } from '../types';
import { dedupeCollections, normalisePostcode, parseUkDate, redactUrl, safeFetch } from '../parsing';
import { decodeHtmlText, londonToday } from './_localgov-strict';

export const NEWARK_SHERWOOD_GSS_CODE = 'E07000175';
const BASE = 'https://app.newark-sherwooddc.gov.uk/bincollection/';
const TAG = 'newark-sherwood';

/** Value of a hidden ASP.NET form field, entity-decoded but otherwise untouched. */
function hiddenField(html: string, name: string): string | null {
  const re = new RegExp(`<input\\b[^>]*name="${name}"[^>]*value="([^"]*)"`, 'i');
  const m = re.exec(html);
  return m ? m[1].replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>') : null;
}

export function parseNewarkAddresses(html: string, postcode: string): BinAddress[] {
  const out: BinAddress[] = [];
  const seen = new Set<string>();
  const re = /<a\b[^>]*href="collection\.aspx\?pid=(\d+)"[^>]*>([\s\S]*?)<\/a>/gi;
  for (let m = re.exec(html); m; m = re.exec(html)) {
    const uprn = m[1];
    if (seen.has(uprn)) continue;
    seen.add(uprn);
    const display = decodeHtmlText(m[2].replace(/<[^>]+>/g, ' '));
    if (display) out.push({ uprn, display, postcode });
  }
  return out;
}

function typeFromClass(cls: string, label: string): BinCollection['bin_type'] {
  if (/glass/i.test(cls) || /glass/i.test(label)) return 'glass';
  if (/garden/i.test(cls) || /garden/i.test(label)) return 'garden';
  if (/food/i.test(cls) || /food/i.test(label)) return 'food';
  if (/recycl/i.test(cls) || /recycl/i.test(label)) return 'recycling';
  if (/refuse/i.test(cls) || /refuse|rubbish/i.test(label)) return 'general';
  return 'other';
}

function colourFromLabel(label: string): string {
  const m = /^(silver|green|brown|blue|black|grey|teal|purple|red)\b/i.exec(label);
  return m ? m[1].toLowerCase() : 'unknown';
}

export function parseNewarkCalendar(html: string, now: Date = new Date()): BinCollection[] {
  const today = londonToday(now);
  const tables = html.split(/<table\b/i).slice(1);
  const out: BinCollection[] = [];
  let sawMonth = false;
  for (const table of tables) {
    const th = /<th>\s*([A-Za-z]+)\s+(\d{4})\s*<\/th>/i.exec(table);
    if (!th) continue;
    sawMonth = true;
    const [, month, year] = th;
    const rowRe = /<tr class="(bin_[a-z]+)">([\s\S]*?)<\/tr>/gi;
    for (let r = rowRe.exec(table); r; r = rowRe.exec(table)) {
      const text = decodeHtmlText(r[2].replace(/<[^>]+>/g, ' '));
      const m = /^(.*?),\s*[A-Za-z]+\s+(\d{1,2})(?:st|nd|rd|th)?\b/.exec(text);
      if (!m) continue;
      const label = m[1].trim();
      const date = parseUkDate(`${m[2]} ${month} ${year}`);
      if (!date || date < today) continue;
      const bin_type = typeFromClass(r[1], label);
      out.push({ bin_type, date, colour: colourFromLabel(label), frequency: 'fortnightly', notes: label });
    }
  }
  if (!sawMonth) throw new Error('Newark and Sherwood: unexpected calendar page');
  return dedupeCollections(out).sort((a, b) => a.date.localeCompare(b.date));
}

/** Minimal cookie jar so the postback runs in the same ASP.NET session. */
function collectCookies(res: Response, jar: Map<string, string>): void {
  const list = typeof res.headers.getSetCookie === 'function' ? res.headers.getSetCookie() : [];
  for (const c of list) {
    const [pair] = c.split(';');
    const eq = pair.indexOf('=');
    if (eq > 0) jar.set(pair.slice(0, eq).trim(), pair.slice(eq + 1).trim());
  }
}

function cookieHeader(jar: Map<string, string>): Record<string, string> {
  return jar.size ? { Cookie: [...jar].map(([k, v]) => `${k}=${v}`).join('; ') } : {};
}

export const newarkSherwoodAdapter: BinAdapter = {
  async lookupAddresses(rawPostcode: string): Promise<BinAddress[]> {
    const postcode = normalisePostcode(rawPostcode);
    const jar = new Map<string, string>();

    const first = await safeFetch(BASE, { tag: TAG });
    if (!first?.ok) throw new Error(`Newark and Sherwood: search page HTTP ${first?.status ?? 'error'}`);
    collectCookies(first, jar);
    const page = await first.text();
    const viewState = hiddenField(page, '__VIEWSTATE');
    const generator = hiddenField(page, '__VIEWSTATEGENERATOR');
    const validation = hiddenField(page, '__EVENTVALIDATION');
    if (viewState === null || validation === null) throw new Error('Newark and Sherwood: form state missing');

    const form = new URLSearchParams({
      __EVENTTARGET: 'ctl00$MainContent$LinkButtonSearch',
      __EVENTARGUMENT: '',
      __VIEWSTATE: viewState,
      __VIEWSTATEGENERATOR: generator ?? '',
      __EVENTVALIDATION: validation,
      ctl00$MainContent$TextBoxSearch: postcode,
    });
    const res = await safeFetch(BASE, {
      tag: TAG,
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', ...cookieHeader(jar) },
      body: form.toString(),
    });
    if (!res?.ok) throw new Error(`Newark and Sherwood: search HTTP ${res?.status ?? 'error'} (${redactUrl(BASE)})`);
    const html = await res.text();
    const addresses = parseNewarkAddresses(html, postcode);
    if (addresses.length === 0 && !/MainContent_TextBoxSearch/.test(html)) {
      throw new Error('Newark and Sherwood: unexpected search result page');
    }
    return addresses;
  },

  async getCollections(address: BinAddress): Promise<BinCollection[]> {
    if (!/^\d+$/.test(address.uprn)) throw new Error('Newark and Sherwood: invalid property id');
    const url = `${BASE}calendar?pid=${address.uprn}`;
    const res = await safeFetch(url, { tag: TAG });
    if (!res?.ok) throw new Error(`Newark and Sherwood: calendar HTTP ${res?.status ?? 'error'} (${redactUrl(url)})`);
    return parseNewarkCalendar(await res.text());
  },
};
