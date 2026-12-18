/**
 * Melton Borough Council bin day adapter.
 * GSS: E07000133
 *
 * melton.gov.uk's bin collection dates live on the "my.melton" location
 * service (my.melton.gov.uk, a PHP site). The flow is plain GETs:
 *
 *   1. GET /collections?location=change&address=<postcode>&layer=
 *        → a list of <a href="set-location?id=<UPRN>&redirect=collections…">address</a>
 *   2. GET /set-location?id=<UPRN>&redirect=collections&rememberloc=
 *        → 302 to /collections with the chosen location held in the
 *          PHPSESSID session cookie (rememberloc is left off, so nothing is
 *          saved beyond the session)
 *   3. GET /collections (same cookie)
 *        → "Refuse … Next refuse collections will be: 19/12/2026, and then 04/01/2027"
 *
 * Past dates (London time) are dropped.
 */

import type { BinAdapter } from './base';
import type { BinAddress, BinCollection } from '../types';
import {
  assertNotBlocked,
  dedupeCollections,
  inferBinType,
  normalisePostcode,
  parseUkDate,
  safeFetch,
} from '../parsing';
import { londonDateKey } from '../collection-time';

export const MELTON_GSS_CODE = 'E07000133';
const TAG = 'Melton';
const BASE = 'https://my.melton.gov.uk';

function decodeEntities(s: string): string {
  return s
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&#0?39;|&apos;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)));
}

export function parseAddressList(html: string, postcode: string): BinAddress[] {
  const out: BinAddress[] = [];
  const seen = new Set<string>();
  const re = /<a[^>]*href="set-location\?id=(\d+)&(?:amp;)?redirect=collections[^"]*"[^>]*>([\s\S]*?)<\/a>/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(html))) {
    const uprn = m[1];
    const display = decodeEntities(m[2].replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim();
    if (!display || seen.has(uprn)) continue;
    seen.add(uprn);
    out.push({ uprn, display, postcode });
  }
  return out;
}

const COLOURS: Record<string, string> = {
  general: 'black',
  recycling: 'blue',
  garden: 'green',
  food: 'unknown',
};

/** Parse each "<h2>Refuse</h2> … <strong>dd/mm/yyyy, and then dd/mm/yyyy</strong>" box. */
export function parseCollectionsPage(html: string, today: string = londonDateKey(new Date())): BinCollection[] {
  const out: BinCollection[] = [];
  const boxes = html.split(/<li[^>]*class="box-item/).slice(1);
  for (const box of boxes) {
    const heading = /<h2>([^<]+)<\/h2>/.exec(box)?.[1]?.trim();
    const datesText = /<strong>([^<]*\d{1,2}\/\d{1,2}\/\d{4}[^<]*)<\/strong>/.exec(box)?.[1];
    if (!heading || !datesText) continue;
    const bin_type = inferBinType(heading);
    for (const raw of datesText.match(/\d{1,2}\/\d{1,2}\/\d{4}/g) ?? []) {
      const date = parseUkDate(raw);
      if (!date || date < today) continue;
      out.push({
        bin_type,
        date,
        colour: COLOURS[bin_type] ?? 'unknown',
        frequency: 'unknown',
        notes: heading,
      });
    }
  }
  return dedupeCollections(out).sort((a, b) => a.date.localeCompare(b.date));
}

/** True when the page is the collections page (with or without dates). */
function isCollectionsPage(html: string): boolean {
  return /Bin Collection Dates/i.test(html);
}

function sessionCookie(res: Response): string {
  const list = typeof res.headers.getSetCookie === 'function' ? res.headers.getSetCookie() : [];
  return list
    .map(c => c.split(';')[0].trim())
    .filter(c => c && !/=deleted$/.test(c))
    .join('; ');
}

export const meltonAdapter: BinAdapter = {
  async lookupAddresses(rawPostcode: string): Promise<BinAddress[]> {
    const postcode = normalisePostcode(rawPostcode);
    const params = new URLSearchParams({ location: 'change', address: postcode, layer: '' });
    const res = await safeFetch(`${BASE}/collections?${params}`, { tag: TAG });
    const body = res ? await res.text() : null;
    assertNotBlocked(res, body, TAG);
    if (!res!.ok) throw new Error(`${TAG}: address lookup HTTP ${res!.status}`);
    if (!isCollectionsPage(body ?? '')) throw new Error(`${TAG}: unexpected address page`);
    return parseAddressList(body ?? '', postcode);
  },

  async getCollections(address: BinAddress): Promise<BinCollection[]> {
    if (!/^\d+$/.test(address.uprn)) throw new Error(`${TAG}: invalid property id`);
    const params = new URLSearchParams({ id: address.uprn, redirect: 'collections', rememberloc: '' });
    const set = await safeFetch(`${BASE}/set-location?${params}`, { redirect: 'manual', tag: TAG });
    assertNotBlocked(set, null, TAG);
    if (!set!.ok && !(set!.status >= 300 && set!.status < 400)) {
      throw new Error(`${TAG}: set-location HTTP ${set!.status}`);
    }
    const cookie = sessionCookie(set!);
    if (!cookie) throw new Error(`${TAG}: no session cookie`);

    const res = await safeFetch(`${BASE}/collections`, { headers: { Cookie: cookie }, tag: TAG });
    const body = res ? await res.text() : null;
    assertNotBlocked(res, body, TAG);
    if (!res!.ok) throw new Error(`${TAG}: collections HTTP ${res!.status}`);
    if (!isCollectionsPage(body ?? '')) throw new Error(`${TAG}: unexpected collections page`);
    return parseCollectionsPage(body ?? '');
  },
};
