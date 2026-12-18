/**
 * Shared postcode lookup for the Devon councils whose websites run the same
 * address-finder service (East Devon, Teignbridge).
 *
 *   GET https://{host}/repositories/hidden-pages/address-finder/?qtype=bins&term={postcode}
 *     → [{ label: "full address", UPRN: "...", Results: "<html fragment>" }, ...]
 *
 * A postcode with no matches answers with a single row that has no UPRN
 * ("No results"), which we treat as an empty list.
 */

import type { BinAddress } from '../types';
import { assertNotBlocked, normalisePostcode, redactUrl, safeFetch } from '../parsing';

export interface DevonFinderRow {
  label?: string;
  UPRN?: string | number | null;
  Results?: string;
}

export function finderRowsToAddresses(rows: DevonFinderRow[], postcode: string): BinAddress[] {
  const out: BinAddress[] = [];
  const seen = new Set<string>();
  for (const row of rows) {
    const uprn = row.UPRN === undefined || row.UPRN === null ? '' : String(row.UPRN).trim();
    if (!/^\d+$/.test(uprn) || seen.has(uprn)) continue;
    seen.add(uprn);
    out.push({
      uprn,
      display: (row.label ?? '').replace(/\s+/g, ' ').replace(/\s+,/g, ',').trim(),
      postcode,
    });
  }
  return out;
}

/** Look up a postcode on `https://{host}`'s address finder. */
export async function devonFinderLookup(
  host: string,
  rawPostcode: string,
  tag: string,
): Promise<BinAddress[]> {
  const postcode = normalisePostcode(rawPostcode);
  const url = new URL(`https://${host}/repositories/hidden-pages/address-finder/`);
  url.searchParams.set('qtype', 'bins');
  url.searchParams.set('term', postcode);
  const res = await safeFetch(url.toString(), {
    tag,
    headers: { Accept: 'application/json' },
  });
  const body = res ? await res.text() : null;
  assertNotBlocked(res, body, tag);
  if (!res!.ok) throw new Error(`${tag}: address finder HTTP ${res!.status} (${redactUrl(url)})`);
  let rows: unknown;
  try {
    rows = JSON.parse(body ?? '');
  } catch {
    throw new Error(`${tag}: address finder returned non-JSON`);
  }
  if (!Array.isArray(rows)) throw new Error(`${tag}: unexpected address finder response`);
  return finderRowsToAddresses(rows as DevonFinderRow[], postcode);
}

/** Today's date in London as YYYY-MM-DD. */
export function londonToday(now: Date = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Europe/London', year: 'numeric', month: '2-digit', day: '2-digit',
  }).format(now);
}

export function decodeEntities(s: string): string {
  return s
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&#0?39;|&apos;/gi, "'")
    .replace(/&quot;/gi, '"')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>');
}

export function stripTags(html: string): string {
  return decodeEntities(html.replace(/<[^>]*>/g, ' ')).replace(/\s+/g, ' ').trim();
}
