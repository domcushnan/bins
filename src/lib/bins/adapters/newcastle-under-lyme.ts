/**
 * Newcastle-under-Lyme Borough Council bin day adapter.
 * GSS: E07000195
 *
 * The "Check your bin day" page on www.newcastle-staffs.gov.uk has a small
 * widget backed by the council's own Bartec proxy:
 *
 *   lookupAddresses
 *     POST /bartec-ajax/<postcode>
 *       → JSON [{ uprn, label }]; an unknown postcode answers a single
 *         placeholder row with a null uprn.
 *
 *   getCollections
 *     GET /homepage/97/check-your-bin-day?uprn=<uprn>
 *       → `.bin-collection-results` with a table of rows:
 *         "Friday 18 December" | "Recycling<br>Food Waste<br>"
 *         (dates carry no year), or "We have no collection information for
 *         this property".
 */

import type { BinAdapter } from './base';
import type { BinAddress, BinCollection } from '../types';
import {
  assertNotBlocked,
  dedupeCollections,
  normalisePostcode,
  parseUkDate,
  redactUrl,
  safeFetch,
} from '../parsing';
import { decodeHtmlText, londonToday } from './_localgov-strict';

export const NEWCASTLE_UNDER_LYME_GSS_CODE = 'E07000195';
const BASE = 'https://www.newcastle-staffs.gov.uk';
const PAGE_URL = `${BASE}/homepage/97/check-your-bin-day`;
const TAG = 'newcastle-under-lyme';
const NAME = 'Newcastle-under-Lyme';

// ── Parsing (exported for tests) ──────────────────────────────────────────────

export function parseNewcastleUnderLymeAddresses(body: unknown, postcode: string): BinAddress[] {
  if (!Array.isArray(body)) throw new Error('Newcastle-under-Lyme: unexpected address lookup response');
  const out: BinAddress[] = [];
  const seen = new Set<string>();
  for (const row of body as Array<{ uprn?: unknown; label?: unknown }>) {
    if (!row || row.uprn === null || row.uprn === undefined) continue;
    const uprn = String(row.uprn).trim();
    const display = typeof row.label === 'string' ? decodeHtmlText(row.label) : '';
    if (!/^\d+$/.test(uprn) || !display || seen.has(uprn)) continue;
    seen.add(uprn);
    out.push({ uprn, display, postcode });
  }
  return out;
}

function binType(name: string): BinCollection['bin_type'] {
  if (/food/i.test(name)) return 'food';
  if (/garden/i.test(name)) return 'garden';
  if (/glass/i.test(name)) return 'glass';
  if (/recycl|paper|card/i.test(name)) return 'recycling';
  if (/rubbish|refuse|general|residual/i.test(name)) return 'general';
  return 'other';
}

function frequency(type: BinCollection['bin_type']): BinCollection['frequency'] {
  if (type === 'food') return 'weekly';
  if (type === 'general' || type === 'recycling' || type === 'garden') return 'fortnightly';
  return 'unknown';
}

export function parseNewcastleUnderLymeCollections(html: string, now: Date = new Date()): BinCollection[] {
  const start = html.indexOf('bin-collection-results');
  if (start < 0 && /no collection information for this property/i.test(html)) return [];
  if (start < 0) throw new Error('Newcastle-under-Lyme: unexpected bin day page');
  const section = html.slice(start);
  const today = londonToday(now);
  const out: BinCollection[] = [];
  for (const row of section.matchAll(/<tr\b[^>]*>([\s\S]*?)<\/tr>/gi)) {
    const cells = [...row[1].matchAll(/<td\b[^>]*>([\s\S]*?)<\/td>/gi)].map((c) => c[1]);
    if (cells.length < 2) continue;
    const date = parseUkDate(decodeHtmlText(cells[0]), now);
    if (!date || date < today) continue;
    for (const part of cells[1].split(/<br\s*\/?>/i)) {
      const name = decodeHtmlText(part);
      if (!name) continue;
      const type = binType(name);
      out.push({ bin_type: type, date, colour: 'unknown', frequency: frequency(type), notes: name });
    }
  }
  return dedupeCollections(out).sort((a, b) => a.date.localeCompare(b.date));
}

// ── HTTP ──────────────────────────────────────────────────────────────────────

export const newcastleUnderLymeAdapter: BinAdapter = {
  async lookupAddresses(rawPostcode: string): Promise<BinAddress[]> {
    const pc = normalisePostcode(rawPostcode).replace(/\s+/g, '');
    // The council search expects the spaced form ("AB1 2CD").
    const postcode = pc.length > 3 ? `${pc.slice(0, -3)} ${pc.slice(-3)}` : pc;
    const url = `${BASE}/bartec-ajax/${encodeURIComponent(postcode)}`;
    const res = await safeFetch(url, {
      method: 'POST',
      headers: { Accept: 'application/json', 'X-Requested-With': 'XMLHttpRequest' },
      tag: TAG,
    });
    const body = res ? await res.text() : null;
    assertNotBlocked(res, body, NAME);
    if (!res!.ok) throw new Error(`Newcastle-under-Lyme address lookup HTTP ${res!.status} (${redactUrl(url)})`);
    let parsed: unknown;
    try {
      parsed = JSON.parse(body ?? '');
    } catch {
      throw new Error('Newcastle-under-Lyme: address lookup did not return JSON');
    }
    return parseNewcastleUnderLymeAddresses(parsed, postcode);
  },

  async getCollections(address: BinAddress): Promise<BinCollection[]> {
    if (!/^\d+$/.test(address.uprn)) throw new Error('Newcastle-under-Lyme: invalid UPRN');
    const url = `${PAGE_URL}?${new URLSearchParams({ uprn: address.uprn })}`;
    const res = await safeFetch(url, { tag: TAG });
    const body = res ? await res.text() : null;
    assertNotBlocked(res, body, NAME);
    if (!res!.ok) throw new Error(`Newcastle-under-Lyme bin day page HTTP ${res!.status} (${redactUrl(url)})`);
    return parseNewcastleUnderLymeCollections(body ?? '');
  },
};
