/**
 * Mid Sussex District Council bin day adapter.
 * GSS: E07000228
 *
 * Mid Sussex runs a Whitespace waste portal at waste.services.midsussex.gov.uk.
 * It is a short server-rendered flow, tracked by a session cookie and a
 * per-visit `Track` id carried in the URLs:
 *
 *   1. GET  /                        → menu; the "View my collections" link
 *                                      (serviceID=A, seq=1) carries the Track id
 *   2. GET  that link                → property lookup form posting to mop.php
 *   3. POST address_postcode=<pc>    → property links ending in `pIndex=N`,
 *                                      or "No properties found…"
 *   4. GET  the chosen property link → "scheduled-collections" panel, one
 *                                      <ul> per collection: dd/mm/yyyy + service
 *
 * The portal never shows a UPRN, and `pIndex` only means something inside one
 * session, so the id we store is a short hash of the property's address text.
 * getCollections replays steps 1-3 and picks the property with the same hash.
 */

import { createHash } from 'node:crypto';
import type { BinAdapter } from './base';
import type { BinAddress, BinCollection } from '../types';
import {
  dedupeCollections,
  inferBinType,
  normalisePostcode,
  parseUkDate,
  redactUrl,
  safeFetch,
} from '../parsing';
import { decodeHtmlText, londonToday } from './_localgov-strict';

const GSS_CODE = 'E07000228';
const ROOT = 'https://waste.services.midsussex.gov.uk/';
const TAG = 'mid-sussex';
const ID_PREFIX = 'ms-';

export interface MidSussexProperty {
  id: string;
  display: string;
  href: string;
}

/** Stable id for a property, derived from its address text. */
export function midSussexPropertyId(raw: string): string {
  const key = raw.toUpperCase().replace(/[^A-Z0-9]/g, '');
  return ID_PREFIX + createHash('sha256').update(key).digest('hex').slice(0, 16);
}

function titleCase(s: string): string {
  return s.toLowerCase().replace(/\b([a-z])/g, c => c.toUpperCase());
}

/** "FLAT 1, 2 EXAMPLE ROAD, TOWN, TOWN, WEST SUSSEX" → "Flat 1, 2 Example Road, Town" */
function tidyAddress(raw: string): string {
  const parts: string[] = [];
  for (const p of raw.split(',').map(s => s.trim()).filter(Boolean)) {
    if (/^west sussex$/i.test(p) || /^\.+$/.test(p)) continue;
    if (parts.length && parts[parts.length - 1].toUpperCase() === p.toUpperCase()) continue;
    parts.push(p);
  }
  return parts.map(titleCase).join(', ');
}

/** Parse the property list returned for a postcode. */
export function parseProperties(html: string): MidSussexProperty[] {
  const out: MidSussexProperty[] = [];
  const linkRe = /<a\b[^>]*href="([^"]*pIndex=\d+[^"]*)"[^>]*>([\s\S]*?)<\/a>/gi;
  let m: RegExpExecArray | null;
  while ((m = linkRe.exec(html)) !== null) {
    const raw = decodeHtmlText(m[2]);
    if (!raw) continue;
    out.push({ id: midSussexPropertyId(raw), display: tidyAddress(raw), href: m[1].replace(/&amp;/g, '&') });
  }
  return out;
}

const SERVICES: Array<[RegExp, BinCollection['bin_type'], string]> = [
  [/food/i, 'food', 'unknown'],
  [/garden/i, 'garden', 'brown'],
  [/recycl/i, 'recycling', 'blue'],
  [/refuse|residual|rubbish|general/i, 'general', 'unknown'],
];

/** Parse the "scheduled-collections" panel. */
export function parseCollections(html: string, now: Date = new Date()): BinCollection[] {
  const start = html.indexOf('id="scheduled-collections"');
  if (start < 0) throw new Error('Mid Sussex bins: collections panel missing from page');
  const end = html.indexOf('</section>', start);
  const panel = html.slice(start, end < 0 ? undefined : end);
  const today = londonToday(now);
  const out: BinCollection[] = [];
  const blockRe = /<ul\b[^>]*>([\s\S]*?)<\/ul>/gi;
  let m: RegExpExecArray | null;
  while ((m = blockRe.exec(panel)) !== null) {
    const cells = [...m[1].matchAll(/<p\b[^>]*>([\s\S]*?)<\/p>/gi)].map(c => decodeHtmlText(c[1]));
    const dateCell = cells.find(c => /^\d{1,2}\/\d{1,2}\/\d{4}$/.test(c));
    const name = cells.find(c => c && c !== dateCell);
    if (!dateCell || !name) continue;
    const date = parseUkDate(dateCell, now);
    if (!date || date < today) continue;
    const known = SERVICES.find(([re]) => re.test(name));
    out.push({
      bin_type: known?.[1] ?? inferBinType(name),
      date,
      colour: known?.[2] ?? 'unknown',
      frequency: 'unknown',
      notes: name,
    });
  }
  return dedupeCollections(out).sort((a, b) => a.date.localeCompare(b.date));
}

/** One portal visit: a cookie jar plus GET/POST helpers. */
class PortalSession {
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
    const h: Record<string, string> = { Accept: 'text/html,application/xhtml+xml', ...extra };
    if (this.cookies.size) h.Cookie = [...this.cookies].map(([k, v]) => `${k}=${v}`).join('; ');
    return h;
  }

  async request(url: string, body?: string): Promise<string> {
    const res = await safeFetch(url, {
      method: body ? 'POST' : 'GET',
      body,
      headers: this.headers(body ? { 'Content-Type': 'application/x-www-form-urlencoded', Referer: ROOT } : {}),
      tag: TAG,
    });
    if (!res) throw new Error(`Mid Sussex bins portal unreachable (${redactUrl(url)})`);
    this.remember(res);
    if (!res.ok) throw new Error(`Mid Sussex bins portal HTTP ${res.status} (${redactUrl(url)})`);
    return res.text();
  }
}

/** Steps 1-3; returns the property-list page. */
async function searchPostcode(session: PortalSession, postcode: string): Promise<string> {
  const menu = await session.request(ROOT);
  const link = /href="([^"]*[?&;]serviceID=A&(?:amp;)?seq=1[^"]*)"/.exec(menu)?.[1];
  if (!link) throw new Error('Mid Sussex bins portal: no "View my collections" link');
  const formPage = await session.request(new URL(link.replace(/&amp;/g, '&'), ROOT).toString());
  const action = /<form\b[^>]*action="([^"]*mop\.php[^"]*)"/i.exec(formPage)?.[1];
  if (!action) throw new Error('Mid Sussex bins portal: no property lookup form');
  const html = await session.request(
    new URL(action.replace(/&amp;/g, '&'), ROOT).toString(),
    new URLSearchParams({
      address_name_number: '',
      address_street: '',
      street_town: '',
      address_postcode: postcode,
    }).toString(),
  );
  if (!/pIndex=\d+/.test(html) && !/No properties found/i.test(html)) {
    throw new Error('Mid Sussex bins portal: unexpected page after postcode search');
  }
  return html;
}

export const midSussexAdapter: BinAdapter = {
  async lookupAddresses(rawPostcode: string): Promise<BinAddress[]> {
    const postcode = normalisePostcode(rawPostcode);
    const html = await searchPostcode(new PortalSession(), postcode);
    const seen = new Set<string>();
    const out: BinAddress[] = [];
    for (const p of parseProperties(html)) {
      if (seen.has(p.id)) continue;
      seen.add(p.id);
      out.push({ uprn: p.id, display: p.display, postcode });
    }
    return out;
  },

  async getCollections(address: BinAddress): Promise<BinCollection[]> {
    const postcode = normalisePostcode(address.postcode);
    const session = new PortalSession();
    const html = await searchPostcode(session, postcode);
    const match = parseProperties(html).find(p => p.id === address.uprn);
    if (!match) throw new Error('Mid Sussex bins portal: property no longer listed for its postcode');
    const page = await session.request(new URL(match.href, ROOT).toString());
    return parseCollections(page);
  },
};

export { GSS_CODE as MID_SUSSEX_GSS_CODE };
