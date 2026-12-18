/**
 * Lancaster City Council bin day adapter.
 * GSS: E07000121
 *
 * Lancaster's bin collection page links to the council's Whitespace
 * resident portal (lcc-wrp.whitespacews.com). It is a short server-rendered
 * flow, tied together by a session cookie and a per-visit `Track` id:
 *
 *   1. GET  /                      → menu; "View my collections" link
 *                                    (serviceID=A) carries the Track id
 *   2. GET  that link              → property lookup form (posts to mop.php)
 *   3. POST address_postcode=<pc>  → property links ending in `pIndex=N`, or
 *                                    "No properties found that match…"
 *   4. GET  a property link        → "Upcoming Collections" panel
 *                                    (#scheduled-collections): one <ul> per
 *                                    collection with a dd/mm/yyyy date and a
 *                                    service name such as
 *                                    "Recycling Red Collection Service".
 *
 * The portal never shows a UPRN and `pIndex` only means something inside one
 * session, so the stored id is a short hash of the property's address text;
 * getCollections replays steps 1-3 and picks the property with that hash.
 */

import { createHash } from 'node:crypto';
import type { BinAdapter } from './base';
import type { BinAddress, BinCollection } from '../types';
import {
  inferBinType,
  normalisePostcode,
  parseUkDate,
  safeFetch,
} from '../parsing';

const GSS_CODE = 'E07000121';
const ROOT = 'https://lcc-wrp.whitespacews.com/';
const ID_PREFIX = 'lwrp-';

export interface LancasterProperty {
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

function londonToday(now: Date): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Europe/London', year: 'numeric', month: '2-digit', day: '2-digit',
  }).format(now);
}

/** Stable id for a property, derived from its address text. */
export function lancasterPropertyId(display: string): string {
  const key = display.toUpperCase().replace(/[^A-Z0-9]/g, '');
  return ID_PREFIX + createHash('sha256').update(key).digest('hex').slice(0, 16);
}

/** "1, EXAMPLE ROAD, LANCASTER, LANCASHIRE" → "1, Example Road, Lancaster". */
function tidyAddress(raw: string): string {
  return raw
    .split(',')
    .map(p => p.trim())
    .filter(p => p && p !== '..' && !/^lancashire$/i.test(p))
    .map(p => (/^[A-Z]{1,2}\d[A-Z\d]?\s*\d[A-Z]{2}$/i.test(p)
      ? p.toUpperCase()
      : p.toLowerCase().replace(/\b([a-z])/g, c => c.toUpperCase())))
    .join(', ');
}

/** Parse the property list returned for a postcode. */
export function parseLancasterProperties(html: string): LancasterProperty[] {
  const out: LancasterProperty[] = [];
  const seen = new Set<string>();
  const linkRe = /<a\b[^>]*href="([^"]*pIndex=\d+[^"]*)"[^>]*>([\s\S]*?)<\/a>/gi;
  let m: RegExpExecArray | null;
  while ((m = linkRe.exec(html)) !== null) {
    const raw = text(m[2]);
    if (!raw) continue;
    const id = lancasterPropertyId(raw);
    if (seen.has(id)) continue;
    seen.add(id);
    out.push({ id, display: tidyAddress(raw), href: decodeEntities(m[1]) });
  }
  return out;
}

const SERVICES: Array<[RegExp, BinCollection['bin_type'], string, BinCollection['frequency']]> = [
  [/food/i, 'food', 'unknown', 'weekly'],
  [/garden/i, 'garden', 'green', 'unknown'],
  [/recycl\w*\s+red/i, 'recycling', 'red', 'unknown'],
  [/recycl\w*\s+yellow/i, 'recycling', 'yellow', 'unknown'],
  [/recycl/i, 'recycling', 'unknown', 'unknown'],
  [/domestic|refuse|general|rubbish/i, 'general', 'unknown', 'unknown'],
];

/** Parse the "Upcoming Collections" panel. Returns null if the panel is missing. */
export function parseLancasterCollections(html: string, now: Date = new Date()): BinCollection[] | null {
  const start = html.indexOf('id="scheduled-collections"');
  if (start < 0) return null;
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
      notes: name.replace(/\s*collection service$/i, '') || undefined,
    });
  }
  // Red and yellow recycling streams are both `recycling`, so dedupe on the
  // service name as well as the date.
  const seen = new Set<string>();
  return out
    .filter(c => {
      const key = `${c.date}:${c.notes ?? c.bin_type}`;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    })
    .sort((a, b) => a.date.localeCompare(b.date));
}

/** One portal visit: a cookie jar plus GET/POST helpers. */
class PortalSession {
  constructor(readonly root:string) {}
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
    if(new URL(url).origin!==new URL(this.root).origin) throw new Error('Unexpected portal origin');
    const res = await safeFetch(url, {
      redirect:'error',
      method: body ? 'POST' : 'GET',
      body,
      headers: this.headers(
        body ? { 'Content-Type': 'application/x-www-form-urlencoded', Referer: this.root } : {},
      ),
    });
    if (!res) throw new Error(`Resident portal unreachable`);
    this.remember(res);
    if (!res.ok) throw new Error(`Resident portal HTTP ${res.status}`);
    return res.text();
  }
}

/** Steps 1-3. Returns the property list (possibly empty). */
async function searchPostcode(session: PortalSession, postcode: string): Promise<LancasterProperty[]> {
  const menu = await session.request(session.root);
  const link = /href="([^"]*[?&;]serviceID=A(?:&[^"]*)?)"/.exec(menu)?.[1];
  if (!link) throw new Error('Resident portal: no "View my collections" link');
  const formPage = await session.request(new URL(decodeEntities(link), session.root).toString());
  const action = /<form\b[^>]*action="([^"]*mop\.php[^"]*)"/i.exec(formPage)?.[1];
  if (!action) throw new Error('Resident portal: no property lookup form');
  const html = await session.request(
    new URL(decodeEntities(action), session.root).toString(),
    new URLSearchParams({
      address_name_number: '',
      address_street: '',
      street_town: '',
      address_postcode: postcode,
    }).toString(),
  );
  const properties = parseLancasterProperties(html);
  if (properties.length === 0 && !/No properties found/i.test(html)) {
    throw new Error('Resident portal: unexpected property search page');
  }
  return properties;
}

export function residentPortal(root:string,parseCollections:(html:string)=>BinCollection[]|null):BinAdapter {
  return {
    async lookupAddresses(rawPostcode: string): Promise<BinAddress[]> {
      const postcode = normalisePostcode(rawPostcode);
      const properties = await searchPostcode(new PortalSession(root), postcode);
      return properties.map(p => ({ uprn: p.id, display: p.display, postcode }));
    },

    async getCollections(address: BinAddress): Promise<BinCollection[]> {
      const postcode = normalisePostcode(address.postcode);
      const session = new PortalSession(root);
      const match = (await searchPostcode(session, postcode)).find(p => p.id === address.uprn);
      if (!match) throw new Error('Resident portal: property no longer listed for its postcode');
      const page = await session.request(new URL(match.href, session.root).toString());
      const collections = parseCollections(page);
      if (collections === null) throw new Error('Resident portal: unexpected collections page');
      return collections;
    },
  };
}

export const lancasterAdapter = residentPortal(ROOT,parseLancasterCollections);
export { GSS_CODE as LANCASTER_GSS_CODE };
