/**
 * Warwick District Council bin day adapter.
 * GSS: E07000222
 *
 * The council's "check your bin day" widget hands off to its Property Portal
 * (estates7.warwickdc.gov.uk), a plain server-rendered MVC site:
 *
 *   1. GET /PropertyPortal/Property/Search?postcode=..&show=Recycling
 *      → a list of links `/PropertyPortal/Property/Recycling/{uprn}`
 *   2. GET /PropertyPortal/Property/Recycling/{uprn}
 *      → one card per bin: `<img alt="Refuse">` then a `waste-dates` block of
 *        `<p>` dates (DD/MM/YYYY; moved dates are wrapped in <strong> and
 *        prefixed with a weekday).
 *
 * The page also states each stream's frequency in a sentence such as
 * "a refuse collection every week ... a recycling collection every fortnight".
 */

import type { BinAdapter } from './base';
import type { BinAddress, BinCollection } from '../types';
import { dedupeCollections, normalisePostcode, parseUkDate, redactUrl, safeFetch } from '../parsing';
import { decodeHtmlText, londonToday } from './_localgov-strict';

export const WARWICK_GSS_CODE = 'E07000222';
const BASE = 'https://estates7.warwickdc.gov.uk/PropertyPortal';
const TAG = 'warwick';

async function getHtml(url: string): Promise<string> {
  const res = await safeFetch(url, { tag: TAG, redirect: 'manual' });
  if (!res) throw new Error(`Warwick portal unreachable (${redactUrl(url)})`);
  if (res.status !== 200) throw new Error(`Warwick portal HTTP ${res.status} (${redactUrl(url)})`);
  return res.text();
}

export function parseWarwickSearch(html: string, postcode: string): BinAddress[] {
  const out: BinAddress[] = [];
  const seen = new Set<string>();
  const re = /<a\b[^>]*href="\/PropertyPortal\/Property\/Recycling\/(\d+)"[^>]*>([\s\S]*?)<\/a>/gi;
  for (let m = re.exec(html); m; m = re.exec(html)) {
    const uprn = m[1];
    if (seen.has(uprn)) continue;
    seen.add(uprn);
    const display = decodeHtmlText(m[2].replace(/<[^>]+>/g, ' '));
    if (display) out.push({ uprn, display, postcode });
  }
  if (out.length === 0 && !/no properties match/i.test(html) && !/Search Results/i.test(html)) {
    throw new Error('Warwick portal: unexpected search page');
  }
  return out;
}

function binType(label: string): BinCollection['bin_type'] {
  if (/food/i.test(label)) return 'food';
  if (/garden/i.test(label)) return 'garden';
  if (/glass/i.test(label)) return 'glass';
  if (/recycl/i.test(label)) return 'recycling';
  if (/refuse|rubbish|general|waste/i.test(label)) return 'general';
  return 'other';
}

function colour(type: BinCollection['bin_type']): string {
  switch (type) {
    case 'general': return 'grey';
    case 'recycling': return 'blue';
    case 'food': return 'grey';
    case 'garden': return 'brown';
    default: return 'unknown';
  }
}

function frequencyFor(html: string, label: string): BinCollection['frequency'] {
  const text = decodeHtmlText(html.replace(/<[^>]+>/g, ' '));
  const escaped = label.toLowerCase().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const m = new RegExp(`${escaped} collection every (week|fortnight|month)`, 'i').exec(text);
  if (!m) return 'unknown';
  return m[1].toLowerCase() === 'week' ? 'weekly' : m[1].toLowerCase() === 'fortnight' ? 'fortnightly' : 'monthly';
}

export function parseWarwickCollections(html: string, now: Date = new Date()): BinCollection[] {
  const today = londonToday(now);
  const cards = html.split(/<div class="col-sm-4 col-lg-3">/i).slice(1);
  if (cards.length === 0) throw new Error('Warwick portal: no collection cards on property page');
  const out: BinCollection[] = [];
  for (const card of cards) {
    const alt = /<img\b[^>]*\balt="([^"]+)"/i.exec(card);
    const datesBlock = /class="[^"]*waste-dates[^"]*"[^>]*>([\s\S]*?)<\/div>/i.exec(card);
    if (!alt || !datesBlock) continue;
    const label = decodeHtmlText(alt[1]);
    const type = binType(label);
    const frequency = frequencyFor(html, label);
    const paras = [...datesBlock[1].matchAll(/<p>([\s\S]*?)<\/p>/gi)].slice(1);
    for (const p of paras) {
      const raw = decodeHtmlText(p[1].replace(/<[^>]+>/g, ' '));
      const dm = /(\d{1,2}\/\d{1,2}\/\d{4})/.exec(raw);
      const date = dm ? parseUkDate(dm[1]) : null;
      if (!date || date < today) continue;
      out.push({ bin_type: type, date, colour: colour(type), frequency, notes: label });
    }
  }
  return dedupeCollections(out).sort((a, b) => a.date.localeCompare(b.date));
}

export const warwickAdapter: BinAdapter = {
  async lookupAddresses(rawPostcode: string): Promise<BinAddress[]> {
    const postcode = normalisePostcode(rawPostcode);
    const url = `${BASE}/Property/Search?postcode=${encodeURIComponent(postcode)}&show=Recycling`;
    return parseWarwickSearch(await getHtml(url), postcode);
  },

  async getCollections(address: BinAddress): Promise<BinCollection[]> {
    if (!/^\d+$/.test(address.uprn)) throw new Error('Warwick: invalid property id');
    const url = `${BASE}/Property/Recycling/${address.uprn}`;
    const res = await safeFetch(url, { tag: TAG, redirect: 'manual' });
    if (!res) throw new Error(`Warwick portal unreachable (${redactUrl(url)})`);
    // Properties without a household waste service (shops, garages and the
    // like) are bounced to their general details page: no collections.
    if (res.status === 302 && /\/PropertyPortal\/Property\/Details\//i.test(res.headers.get('location') ?? '')) {
      return [];
    }
    if (res.status !== 200) throw new Error(`Warwick portal HTTP ${res.status} (${redactUrl(url)})`);
    return parseWarwickCollections(await res.text());
  },
};
