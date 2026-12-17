/**
 * Wiltshire Council bin day adapter.
 * GSS: E06000054
 *
 * The council's waste collection day form is hosted on its own Azure app
 * (ilambassadorformsprod.azurewebsites.net/wastecollectiondays). The form's
 * script posts plain urlencoded data to two endpoints, no token or session:
 *
 *   1. POST /wastecollectiondays/addresslist
 *        Month, Year, Postcode, Uprn=''
 *        → { IsSuccess, Message, Model: { PostcodeAddresses: [{ UPRN, Address }] } }
 *      IsSuccess is false with "No address found…" for postcodes outside
 *      Wiltshire.
 *   2. POST /wastecollectiondays/collectionlist
 *        Month, Year, Postcode, Uprn
 *        → an HTML fragment of one card per collection day for that month:
 *          <span class="card-collection-date">18 </span>
 *          <span class="card-collection-month">December 2026</span>
 *          <li class="collection-type-RES">Household waste</li>
 *
 * We fetch this month and next month, then drop past dates.
 */

import type { BinAdapter } from './base';
import type { BinAddress, BinCollection } from '../types';
import {
  BROWSER_UA,
  dedupeCollections,
  inferBinType,
  normalisePostcode,
  parseUkDate,
} from '../parsing';

const GSS_CODE = 'E06000054';
const BASE = 'https://ilambassadorformsprod.azurewebsites.net/wastecollectiondays';
const TIMEOUT_MS = 20_000;

export interface WiltshireAddressRow {
  UPRN?: string | number | null;
  Address?: string | null;
  Postcode?: string | null;
}

export interface WiltshireAddressResponse {
  IsSuccess?: boolean;
  Message?: string | null;
  Model?: { PostcodeAddresses?: WiltshireAddressRow[] | null } | null;
}

interface MonthRef { month: number; year: number }

/** This month and next month in London time. */
export function monthsToFetch(now: Date = new Date()): MonthRef[] {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Europe/London', year: 'numeric', month: 'numeric',
  }).formatToParts(now);
  const year = Number(parts.find(p => p.type === 'year')?.value);
  const month = Number(parts.find(p => p.type === 'month')?.value);
  const next = month === 12 ? { month: 1, year: year + 1 } : { month: month + 1, year };
  return [{ month, year }, next];
}

function londonToday(now: Date): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Europe/London', year: 'numeric', month: '2-digit', day: '2-digit',
  }).format(now);
}

function decodeEntities(s: string): string {
  return s
    .replace(/&nbsp;/gi, ' ')
    .replace(/&#39;|&#x27;/gi, "'")
    .replace(/&quot;/gi, '"')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&amp;/gi, '&');
}

function textOf(html: string): string {
  return decodeEntities(html.replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim();
}

export function addressResponseToAddresses(data: WiltshireAddressResponse, postcode: string): BinAddress[] {
  if (!data || typeof data !== 'object') throw new Error('Wiltshire: unexpected address response');
  if (!data.IsSuccess) {
    // The form's own "not ours / no match" answer is a genuine empty result.
    if (/no address found/i.test(data.Message ?? '')) return [];
    throw new Error('Wiltshire: address search failed');
  }
  const rows = data.Model?.PostcodeAddresses;
  if (!Array.isArray(rows)) throw new Error('Wiltshire: unexpected address response');
  const out: BinAddress[] = [];
  const seen = new Set<string>();
  for (const r of rows) {
    const uprn = r.UPRN === undefined || r.UPRN === null ? '' : String(r.UPRN).trim();
    if (!/^\d+$/.test(uprn) || seen.has(uprn)) continue;
    seen.add(uprn);
    out.push({
      uprn,
      display: (r.Address ?? '').replace(/\s+/g, ' ').trim(),
      postcode: (r.Postcode ?? '').trim() || postcode,
    });
  }
  return out;
}

function binTypeFor(code: string, text: string): BinCollection['bin_type'] {
  switch (code.toUpperCase()) {
    case 'RES': return 'general';
    case 'POD': return 'recycling';
  }
  if (/household\s+waste/i.test(text)) return 'general';
  return inferBinType(text);
}

function colourFor(type: BinCollection['bin_type'], text: string): string {
  const lid = /\b(black|blue|green|brown|purple|grey|red)\s+lid/i.exec(text);
  if (lid) return lid[1].toLowerCase();
  switch (type) {
    case 'general': return 'black';
    case 'recycling': return 'blue';
    case 'garden': return 'green';
    default: return 'unknown';
  }
}

/** Parse one month's collection cards. */
export function parseCollectionList(html: string): BinCollection[] {
  if (!/Collection dates|card-collection-date/i.test(html)) {
    throw new Error('Wiltshire: unexpected collection response');
  }
  const out: BinCollection[] = [];
  const cards = html.split(/class="card h-100"/i).slice(1);
  for (const card of cards) {
    const day = /class="card-collection-date"[^>]*>\s*(\d{1,2})\s*</i.exec(card);
    const month = /class="card-collection-month"[^>]*>\s*([A-Za-z]+\s+\d{4})\s*</i.exec(card);
    if (!day || !month) continue;
    const date = parseUkDate(`${day[1]} ${month[1]}`);
    if (!date) continue;
    const items = card.matchAll(/<li[^>]*class="collection-type-([A-Za-z0-9_-]+)"[^>]*>([\s\S]*?)<\/li>/gi);
    for (const m of items) {
      const text = textOf(m[2]);
      const bin_type = binTypeFor(m[1], text);
      out.push({ bin_type, date, colour: colourFor(bin_type, text), frequency: 'unknown', notes: text || undefined });
    }
  }
  return out;
}

export function upcomingOnly(collections: BinCollection[], now: Date = new Date()): BinCollection[] {
  const today = londonToday(now);
  return dedupeCollections(collections.filter(c => c.date >= today)).sort((a, b) => a.date.localeCompare(b.date));
}

async function post(path: string, form: Record<string, string>): Promise<Response> {
  const res = await fetch(`${BASE}/${path}`, {
    method: 'POST',
    headers: {
      'User-Agent': BROWSER_UA,
      'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8',
      'X-Requested-With': 'XMLHttpRequest',
      Referer: `${BASE}/index`,
    },
    body: new URLSearchParams(form).toString(),
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  if (!res.ok) throw new Error(`Wiltshire: HTTP ${res.status}`);
  return res;
}

export const wiltshireAdapter: BinAdapter = {
  async lookupAddresses(rawPostcode: string): Promise<BinAddress[]> {
    const postcode = normalisePostcode(rawPostcode);
    const [{ month, year }] = monthsToFetch();
    const res = await post('addresslist', { Month: String(month), Year: String(year), Postcode: postcode, Uprn: '' });
    let data: WiltshireAddressResponse;
    try {
      data = (await res.json()) as WiltshireAddressResponse;
    } catch {
      throw new Error('Wiltshire: unexpected address response');
    }
    return addressResponseToAddresses(data, postcode);
  },

  async getCollections(address: BinAddress): Promise<BinCollection[]> {
    const uprn = String(address.uprn).trim();
    if (!/^\d+$/.test(uprn)) throw new Error('Wiltshire: invalid UPRN');
    const postcode = normalisePostcode(address.postcode);
    const pages = await Promise.all(
      monthsToFetch().map(async ({ month, year }) => {
        const res = await post('collectionlist', { Month: String(month), Year: String(year), Postcode: postcode, Uprn: uprn });
        return parseCollectionList(await res.text());
      }),
    );
    return upcomingOnly(pages.flat());
  },
};

export { GSS_CODE as WILTSHIRE_GSS_CODE };
