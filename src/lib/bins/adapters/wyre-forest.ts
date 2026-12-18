/**
 * Wyre Forest District Council bin day adapter.
 * GSS: E07000239
 *
 * The council's "Collection days" tool (forms.wyreforestdc.gov.uk/wastecollections)
 * is a small ASP.NET Core MVC app with antiforgery tokens:
 *
 *   1. GET  /wastecollections                      → antiforgery cookie + form token
 *   2. POST /wastecollections/Home/LookupPostcode   (Postcode, token)
 *        → page with <select name="SelectedUprn"> of addresses, or an
 *          "alert-error" box saying "No results returned"
 *   3. POST /wastecollections/Home/GetCollections   (Postcode, SelectedUprn, token)
 *        → "Upcoming bin collections": one .collection-tile per stream, with an
 *          h3.service-name ("Recycling", "Rubbish", …) and a "Next collection"
 *          value like "Tuesday, 29 December 2026".
 *
 * Each lookup runs in its own small cookie jar.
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

export const WYRE_FOREST_GSS_CODE = 'E07000239';
const ORIGIN = 'https://forms.wyreforestdc.gov.uk';
const BASE = `${ORIGIN}/wastecollections`;
const NAME = 'Wyre Forest';
const TIMEOUT_MS = 20_000;

// ── Parsing (exported for tests) ──────────────────────────────────────────────

export function extractWyreForestToken(html: string): string | null {
  const m =
    /name="__RequestVerificationToken"[^>]*value="([^"]+)"/.exec(html) ??
    /value="([^"]+)"[^>]*name="__RequestVerificationToken"/.exec(html);
  return m ? m[1] : null;
}

export function parseWyreForestAddresses(html: string, postcode: string): BinAddress[] {
  const select = /<select\b[^>]*\bname="SelectedUprn"[^>]*>([\s\S]*?)<\/select>/i.exec(html);
  if (!select) {
    const alert = /<div[^>]*class="[^"]*\balert-error\b[^"]*"[^>]*>([\s\S]*?)<\/div>/i.exec(html);
    if (alert && /no results/i.test(decodeHtmlText(alert[1]))) return [];
    if (alert) throw new Error(`${NAME}: address lookup reported an error`);
    throw new Error(`${NAME}: unexpected address page (no address list)`);
  }
  const out: BinAddress[] = [];
  const seen = new Set<string>();
  for (const m of select[1].matchAll(/<option\b[^>]*\bvalue="(\d+)"[^>]*>([\s\S]*?)<\/option>/gi)) {
    const display = decodeHtmlText(m[2]);
    if (!display || seen.has(m[1])) continue;
    seen.add(m[1]);
    out.push({ uprn: m[1], display, postcode });
  }
  return out;
}

function streamFor(name: string): { bin_type: BinCollection['bin_type']; colour: string } {
  if (/garden/i.test(name)) return { bin_type: 'garden', colour: 'unknown' };
  if (/food/i.test(name)) return { bin_type: 'food', colour: 'unknown' };
  if (/glass/i.test(name)) return { bin_type: 'glass', colour: 'unknown' };
  if (/recycl/i.test(name)) return { bin_type: 'recycling', colour: 'unknown' };
  if (/rubbish|refuse|general|residual/i.test(name)) return { bin_type: 'general', colour: 'unknown' };
  return { bin_type: 'other', colour: 'unknown' };
}

const DATE_RE = /\b(?:Mon|Tues|Wednes|Thurs|Fri|Satur|Sun)day,? \d{1,2}(?:st|nd|rd|th)? [A-Z][a-z]+ \d{4}\b/g;

export function parseWyreForestCollections(html: string, now: Date = new Date()): BinCollection[] {
  const start = html.search(/class="collections-grid"/);
  if (start < 0) {
    if (/Upcoming bin collections|API error:\s*No results returned/i.test(html)) return [];
    throw new Error(`${NAME}: unexpected collections page`);
  }
  const grid = html.slice(start);
  const tiles = grid.split(/<div\b[^>]*class="collection-tile"/i).slice(1);
  const today = londonToday(now);
  const out: BinCollection[] = [];
  for (const tile of tiles) {
    const nameMatch = /<h3\b[^>]*class="service-name"[^>]*>([\s\S]*?)<\/h3>/i.exec(tile);
    if (!nameMatch) continue;
    const name = decodeHtmlText(nameMatch[1]);
    const { bin_type, colour } = streamFor(name);
    const text = decodeHtmlText(tile.slice(nameMatch.index + nameMatch[0].length));
    for (const d of text.matchAll(DATE_RE)) {
      const date = parseUkDate(d[0]);
      if (!date || date < today) continue;
      out.push({ bin_type, date, colour, frequency: 'unknown', notes: name });
    }
  }
  return dedupeCollections(out).sort((a, b) => a.date.localeCompare(b.date));
}

// ── HTTP session ─────────────────────────────────────────────────────────────

class FormSession {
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

  /** One request, following a same-site redirect with a GET. */
  async request(url: string, form?: Record<string, string>, hops = 0): Promise<{ res: Response | null; body: string | null }> {
    let res: Response;
    try {
      res = await fetch(url, {
        method: form ? 'POST' : 'GET',
        headers: this.headers(
          form ? { 'Content-Type': 'application/x-www-form-urlencoded', Referer: BASE } : {},
        ),
        body: form ? new URLSearchParams(form).toString() : undefined,
        redirect: 'manual',
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
    } catch {
      return { res: null, body: null };
    }
    this.absorb(res);
    const loc = res.headers.get('location');
    if (res.status >= 300 && res.status < 400 && loc && hops < 3) {
      const next = new URL(loc, url);
      if (next.origin !== ORIGIN) throw new Error(`${NAME}: redirected to an unexpected host`);
      return this.request(next.toString(), undefined, hops + 1);
    }
    return { res, body: await res.text() };
  }

  /** Load the start page and return its form token. */
  async open(): Promise<string> {
    const { res, body } = await this.request(BASE);
    assertNotBlocked(res, body, NAME);
    if (!res!.ok) throw new Error(`${NAME}: start page HTTP ${res!.status}`);
    const token = extractWyreForestToken(body ?? '');
    if (!token) throw new Error(`${NAME}: unexpected start page (no form token)`);
    return token;
  }

  async post(path: string, form: Record<string, string>, what: string): Promise<string> {
    const { res, body } = await this.request(`${BASE}${path}`, form);
    assertNotBlocked(res, body, NAME);
    if (!res!.ok) throw new Error(`${NAME}: ${what} HTTP ${res!.status}`);
    return body ?? '';
  }
}

export const wyreForestAdapter: BinAdapter = {
  async lookupAddresses(rawPostcode: string): Promise<BinAddress[]> {
    const postcode = normalisePostcode(rawPostcode);
    const session = new FormSession();
    const token = await session.open();
    const html = await session.post(
      '/Home/LookupPostcode',
      { Postcode: postcode, __RequestVerificationToken: token },
      'address lookup',
    );
    return parseWyreForestAddresses(html, postcode);
  },

  async getCollections(address: BinAddress): Promise<BinCollection[]> {
    const uprn = String(address.uprn).trim();
    if (!/^\d+$/.test(uprn)) throw new Error(`${NAME}: invalid UPRN`);
    const session = new FormSession();
    const token = await session.open();
    const html = await session.post(
      '/Home/GetCollections',
      { Postcode: normalisePostcode(address.postcode), SelectedUprn: uprn, __RequestVerificationToken: token },
      'collections',
    );
    return parseWyreForestCollections(html);
  },
};
