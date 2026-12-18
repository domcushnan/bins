/**
 * Ashford Borough Council bin day adapter.
 * GSS: E07000105
 *
 * The council's "Waste Collection Day Lookup" (secure.ashford.gov.uk) is an
 * ASP.NET WebForms page. Plain form posts drive it, carrying the page's
 * __VIEWSTATE / __EVENTVALIDATION fields and the session cookie between steps:
 *
 *   1. GET  /waste/collectiondaylookup/          → empty form
 *   2. POST TextBox_PostCode + Button_PostCodeSearch
 *        → DropDownList_Addresses, option values are UPRNs
 *   3. POST DropDownList_Addresses + Button_SelectAddress
 *        → one block per stream (Household, Recycling, Food, Garden) with a
 *          `Label_<Stream>Waste_Date` span such as "Tuesday 22/12/2026" and
 *          the frequency in bold ("fortnightly", "weekly").
 *
 * Each stream shows only its next date, so the schedule holds at most one
 * entry per stream.
 */

import type { BinAdapter } from './base';
import type { BinAddress, BinCollection } from '../types';
import {
  BROWSER_UA,
  assertNotBlocked,
  dedupeCollections,
  inferFrequency,
  normalisePostcode,
  parseUkDate,
} from '../parsing';
import { decodeHtmlText, londonToday } from './_localgov-strict';

const GSS_CODE = 'E07000105';
const PAGE_URL = 'https://secure.ashford.gov.uk/waste/collectiondaylookup/';
const TAG = 'Ashford';
const TIMEOUT_MS = 20_000;
const PREFIX = 'ctl00$ContentPlaceHolder1$CollectionDayLookup2$';

interface Stream {
  key: string;
  bin_type: BinCollection['bin_type'];
  colour: string;
  label: string;
}

const STREAMS: Stream[] = [
  { key: 'Household', bin_type: 'general', colour: 'grey', label: 'Household refuse' },
  { key: 'Recycling', bin_type: 'recycling', colour: 'green', label: 'Recycling' },
  { key: 'Food', bin_type: 'food', colour: 'black', label: 'Food waste' },
  { key: 'Garden', bin_type: 'garden', colour: 'brown', label: 'Garden waste' },
];

// ── HTTP session ─────────────────────────────────────────────────────────────

class LookupSession {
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
    const h: Record<string, string> = { 'User-Agent': BROWSER_UA, ...extra };
    if (this.cookies.size) h.Cookie = [...this.cookies].map(([k, v]) => `${k}=${v}`).join('; ');
    return h;
  }

  /** GET or POST the lookup page; throws on refusal, challenge or HTTP error. */
  async send(form?: Record<string, string>): Promise<string> {
    let res: Response | null = null;
    try {
      res = await fetch(PAGE_URL, {
        method: form ? 'POST' : 'GET',
        headers: this.headers(form ? { 'Content-Type': 'application/x-www-form-urlencoded', Referer: PAGE_URL } : {}),
        body: form ? new URLSearchParams(form).toString() : undefined,
        redirect: 'manual',
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
    } catch {
      res = null;
    }
    const body = res ? await res.text() : null;
    assertNotBlocked(res, body, TAG);
    this.absorb(res!);
    if (!res!.ok) throw new Error(`${TAG}: lookup page HTTP ${res!.status}`);
    return body ?? '';
  }
}

// ── Parsing ──────────────────────────────────────────────────────────────────

/** The hidden WebForms state fields (__VIEWSTATE and friends). */
export function hiddenFields(html: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const m of html.matchAll(/<input\b[^>]*type="hidden"[^>]*>/gi)) {
    const name = /\bname="([^"]+)"/.exec(m[0])?.[1];
    if (!name) continue;
    const value = /\bvalue="([^"]*)"/.exec(m[0])?.[1] ?? '';
    out[name] = decodeHtmlText(value);
  }
  if (!out.__VIEWSTATE) throw new Error(`${TAG}: unexpected page (no form state)`);
  return out;
}

/** Address options from the search result page. */
export function parseAshfordAddresses(html: string, postcode: string): BinAddress[] {
  const select = /<select\b[^>]*DropDownList_Addresses[^>]*>([\s\S]*?)<\/select>/i.exec(html);
  if (!select) {
    if (/No addresses could be found/i.test(html)) return [];
    throw new Error(`${TAG}: unexpected page (no address list)`);
  }
  const out: BinAddress[] = [];
  const seen = new Set<string>();
  for (const m of select[1].matchAll(/<option\b[^>]*\bvalue="(\d+)"[^>]*>([\s\S]*?)<\/option>/gi)) {
    const uprn = m[1];
    const display = decodeHtmlText(m[2]);
    if (uprn === '0' || !display || /no addresses found/i.test(display) || seen.has(uprn)) continue;
    seen.add(uprn);
    out.push({ uprn, display, postcode });
  }
  return out;
}

/** Next date per stream from the results page; past dates dropped. */
export function parseAshfordCollections(html: string, now: Date = new Date()): BinCollection[] {
  if (!/Label_FullAddress/.test(html)) throw new Error(`${TAG}: unexpected page (no collection details)`);
  const today = londonToday(now);
  const out: BinCollection[] = [];
  for (const s of STREAMS) {
    const dateRe = new RegExp(`Label_${s.key}Waste_Date"[^>]*>([^<]*)<`);
    const m = dateRe.exec(html);
    if (!m) continue;
    const raw = decodeHtmlText(m[1]);
    const dm = /(\d{1,2}\/\d{1,2}\/\d{4})/.exec(raw);
    const date = dm ? parseUkDate(dm[1]) : null;
    if (!date || date < today) continue;
    const dayIdx = html.indexOf(`Label_${s.key}Waste_Day`);
    const around = dayIdx >= 0 ? html.slice(dayIdx, m.index) : '';
    out.push({
      bin_type: s.bin_type,
      date,
      colour: s.colour,
      frequency: inferFrequency(around.replace(/<[^>]+>/g, ' ')),
      notes: s.label,
    });
  }
  return dedupeCollections(out).sort((a, b) => a.date.localeCompare(b.date));
}

async function searchPostcode(session: LookupSession, postcode: string): Promise<string> {
  const start = await session.send();
  return session.send({
    ...hiddenFields(start),
    [`${PREFIX}TextBox_PostCode`]: postcode,
    [`${PREFIX}Button_PostCodeSearch`]: 'Continue >',
  });
}

export const ashfordAdapter: BinAdapter = {
  async lookupAddresses(rawPostcode: string): Promise<BinAddress[]> {
    const postcode = normalisePostcode(rawPostcode);
    const html = await searchPostcode(new LookupSession(), postcode);
    return parseAshfordAddresses(html, postcode);
  },

  async getCollections(address: BinAddress): Promise<BinCollection[]> {
    const uprn = String(address.uprn).trim();
    if (!/^\d+$/.test(uprn)) throw new Error(`${TAG}: invalid UPRN`);
    const session = new LookupSession();
    const results = await searchPostcode(session, normalisePostcode(address.postcode));
    const listed = parseAshfordAddresses(results, address.postcode);
    if (!listed.some(a => a.uprn === uprn)) throw new Error(`${TAG}: address not found for postcode`);
    const html = await session.send({
      ...hiddenFields(results),
      [`${PREFIX}DropDownList_Addresses`]: uprn,
      [`${PREFIX}Button_SelectAddress`]: 'Continue >',
    });
    return parseAshfordCollections(html);
  },
};

export { GSS_CODE as ASHFORD_GSS_CODE };
