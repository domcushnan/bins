/**
 * Norwich City Council bin day adapter.
 * GSS: E07000148
 *
 * Norwich's "Bins and recycling" page links to the council's Whitespace
 * waste portal (bnr-wrp.whitespacews.com). It is a short server-rendered
 * flow, tracked by a session cookie and a per-visit `Track` id in the URLs:
 *
 *   1. GET  /                         → menu; the "View my collections" link
 *                                       (serviceID=A) carries the Track id
 *   2. GET  that link                 → property lookup form (posts to mop.php)
 *   3. POST address_postcode=<pc>     → list of properties, each a link
 *                                       ending in `pIndex=N`
 *   4. GET  the chosen property link  → upcoming collections, one block per
 *                                       collection: date (dd/mm/yyyy) + service
 *
 * The portal never shows a UPRN, and `pIndex` is only meaningful inside one
 * session. So the id we store is a short hash of the property's address text;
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

const GSS_CODE = 'E07000148';
const ROOT = 'https://bnr-wrp.whitespacews.com/';
const TAG = 'norwich';
const ID_PREFIX = 'wrp-';

export interface NorwichProperty {
  id: string;
  display: string;
  href: string;
}

function decodeEntities(s: string): string {
  return s
    .replace(/&nbsp;/g, ' ')
    .replace(/&quot;/g, '"')
    .replace(/&#0?39;|&#x27;|&apos;/gi, "'")
    .replace(/&amp;/g, '&');
}

function text(fragment: string): string {
  return decodeEntities(fragment.replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim();
}

/** Stable id for a property, derived from its address text. */
export function propertyId(display: string): string {
  const key = display.toUpperCase().replace(/[^A-Z0-9]/g, '');
  return ID_PREFIX + createHash('sha256').update(key).digest('hex').slice(0, 16);
}

function tidyAddress(raw: string): string {
  // "12, EXAMPLE ROAD, NORWICH, NORFOLK, ZZ1 1ZZ" → title-cased, no county
  return raw
    .split(',')
    .map(p => p.trim())
    .filter(p => p && !/^norfolk$/i.test(p))
    .map(p => (/^[A-Z]{1,2}\d[A-Z\d]?\s*\d[A-Z]{2}$/i.test(p) ? p.toUpperCase() : p.toLowerCase().replace(/\b([a-z])/g, c => c.toUpperCase())))
    .join(', ');
}

/** Parse the property list returned for a postcode. */
export function parseProperties(html: string): NorwichProperty[] {
  const out: NorwichProperty[] = [];
  const linkRe = /<a\b[^>]*href="([^"]*pIndex=\d+[^"]*)"[^>]*>([\s\S]*?)<\/a>/gi;
  let m: RegExpExecArray | null;
  while ((m = linkRe.exec(html)) !== null) {
    const raw = text(m[2]);
    if (!raw) continue;
    out.push({ id: propertyId(raw), display: tidyAddress(raw), href: decodeEntities(m[1]) });
  }
  return out;
}

const SERVICES: Array<[RegExp, BinCollection['bin_type'], string, BinCollection['frequency']]> = [
  [/food/i, 'food', 'unknown', 'weekly'],
  [/garden/i, 'garden', 'brown', 'fortnightly'],
  [/recycl/i, 'recycling', 'blue', 'unknown'],
  [/domestic|refuse|general|rubbish/i, 'general', 'black', 'unknown'],
];

function londonToday(now: Date): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Europe/London', year: 'numeric', month: '2-digit', day: '2-digit',
  }).format(now);
}

/** Parse the "upcoming scheduled collections" list. */
export function parseCollections(html: string, now: Date = new Date()): BinCollection[] {
  const start = html.indexOf('id="scheduled-collections"');
  if (start < 0) return [];
  const end = html.indexOf('</section>', start);
  const panel = html.slice(start, end < 0 ? undefined : end);
  const today = londonToday(now);
  const out: BinCollection[] = [];
  const blockRe = /<ul\b[^>]*>([\s\S]*?)<\/ul>/gi;
  let m: RegExpExecArray | null;
  while ((m = blockRe.exec(panel)) !== null) {
    const cells = [...m[1].matchAll(/<p\b[^>]*>([\s\S]*?)<\/p>/gi)].map(c => text(c[1]));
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
      frequency: known?.[3] ?? 'unknown',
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

  async request(url: string, init: { method?: string; body?: string } = {}): Promise<string> {
    const res = await safeFetch(url, {
      method: init.method ?? 'GET',
      body: init.body,
      headers: this.headers(
        init.body ? { 'Content-Type': 'application/x-www-form-urlencoded', Referer: ROOT } : {},
      ),
      tag: TAG,
    });
    if (!res) throw new Error(`Norwich bins portal unreachable (${redactUrl(url)})`);
    this.remember(res);
    if (!res.ok) throw new Error(`Norwich bins portal HTTP ${res.status} (${redactUrl(url)})`);
    return res.text();
  }
}

async function searchPostcode(session: PortalSession, postcode: string): Promise<string> {
  const menu = await session.request(ROOT);
  const link = /href="([^"]*[?&;]serviceID=A(?:&[^"]*)?)"/.exec(menu)?.[1];
  if (!link) throw new Error('Norwich bins portal: no "View my collections" link');
  const formPage = await session.request(new URL(decodeEntities(link), ROOT).toString());
  const action = /<form\b[^>]*action="([^"]*mop\.php[^"]*)"/i.exec(formPage)?.[1];
  if (!action) throw new Error('Norwich bins portal: no property lookup form');
  return session.request(new URL(decodeEntities(action), ROOT).toString(), {
    method: 'POST',
    body: new URLSearchParams({
      address_name_number: '',
      address_street: '',
      street_town: '',
      address_postcode: postcode,
    }).toString(),
  });
}

export const norwichAdapter: BinAdapter = {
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
    if (!match) throw new Error('Norwich bins portal: property no longer listed for its postcode');
    const page = await session.request(new URL(match.href, ROOT).toString());
    if (!page.includes('id="scheduled-collections"')) {
      throw new Error('Norwich bins portal: unexpected collections page');
    }
    return parseCollections(page);
  },
};

export { GSS_CODE as NORWICH_GSS_CODE };
