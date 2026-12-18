/**
 * Lichfield District Council bin day adapter.
 * GSS: E07000194
 *
 * The "Bin collection dates" page on lichfielddc.gov.uk (Jadu CMS) is backed
 * by a Bartec lookup the council proxies itself:
 *
 *   1. POST /bartec_ajax/{postcode without spaces}
 *      → {success: true, addresses: [{uprn, label}]}
 *        or 404 {success: false, error: "No addresses found"}
 *   2. GET  /homepage/6/bin-collection-dates?uprn={uprn}
 *      → one `bin-collection-tasks` card per stream with a heading
 *        ("Black Bin", "Blue Bin", "Blue Bag", "Brown Bin") and a
 *        `bin-collection-tasks__date` such as "21st December" (no year).
 *
 * Only the next date for each stream is shown.
 */

import type { BinAdapter } from './base';
import type { BinAddress, BinCollection } from '../types';
import { normalisePostcode, parseUkDate, redactUrl, safeFetch } from '../parsing';
import { decodeHtmlText, londonToday } from './_localgov-strict';

export const LICHFIELD_GSS_CODE = 'E07000194';
const BASE = 'https://www.lichfielddc.gov.uk';
const TAG = 'lichfield';

interface BartecAddressResponse {
  success?: boolean;
  error?: string;
  addresses?: Array<{ uprn?: string | number; label?: string }>;
}

export function bartecToAddresses(data: BartecAddressResponse, postcode: string): BinAddress[] {
  if (!Array.isArray(data.addresses)) throw new Error('Lichfield: unexpected address response');
  const out: BinAddress[] = [];
  for (const a of data.addresses) {
    const uprn = a.uprn === undefined || a.uprn === null ? '' : String(a.uprn).trim();
    const display = a.label ? decodeHtmlText(a.label) : '';
    if (/^\d+$/.test(uprn) && display) out.push({ uprn, display, postcode });
  }
  return out;
}

function streamFor(heading: string): { bin_type: BinCollection['bin_type']; colour: string } {
  const colour = /\b(black|blue|brown|green|grey|purple|red)\b/i.exec(heading)?.[1].toLowerCase() ?? 'unknown';
  if (/food/i.test(heading)) return { bin_type: 'food', colour };
  if (/garden|brown/i.test(heading)) return { bin_type: 'garden', colour };
  if (/glass/i.test(heading)) return { bin_type: 'glass', colour };
  if (/recycl|blue/i.test(heading)) return { bin_type: 'recycling', colour };
  if (/black|refuse|rubbish|general/i.test(heading)) return { bin_type: 'general', colour };
  return { bin_type: 'other', colour };
}

export function parseLichfieldTasks(html: string, now: Date = new Date()): BinCollection[] {
  if (!/bin-collection-results|bin-collection-tasks/.test(html)) {
    throw new Error('Lichfield: unexpected collection page');
  }
  const today = londonToday(now);
  const out: BinCollection[] = [];
  const cards = html.split(/<li class="list__item">/i).slice(1);
  for (const card of cards) {
    const h = /<h3 class="bin-collection-tasks__heading">([\s\S]*?)<\/h3>/i.exec(card);
    const d = /<p class="bin-collection-tasks__date">([\s\S]*?)<\/p>/i.exec(card);
    if (!h || !d) continue;
    const heading = decodeHtmlText(
      h[1].replace(/<span class="visually-hidden">[\s\S]*?<\/span>/gi, '').replace(/<[^>]+>/g, ' '),
    );
    const date = parseUkDate(decodeHtmlText(d[1].replace(/<[^>]+>/g, ' ')), now);
    if (!heading || !date || date < today) continue;
    const { bin_type, colour } = streamFor(heading);
    out.push({ bin_type, date, colour, frequency: 'fortnightly', notes: heading });
  }
  // Not deduped by type: a "Blue Bin" and a "Blue Bag" can share a date and
  // are separate things to put out.
  return out.sort((a, b) => a.date.localeCompare(b.date));
}

export const lichfieldAdapter: BinAdapter = {
  async lookupAddresses(rawPostcode: string): Promise<BinAddress[]> {
    const postcode = normalisePostcode(rawPostcode);
    const url = `${BASE}/bartec_ajax/${encodeURIComponent(postcode.replace(/\s+/g, ''))}`;
    const res = await safeFetch(url, {
      tag: TAG,
      method: 'POST',
      headers: { Accept: 'application/json', 'X-Requested-With': 'XMLHttpRequest' },
    });
    if (!res) throw new Error(`Lichfield: address lookup unreachable (${redactUrl(url)})`);
    const isJson = (res.headers.get('content-type') ?? '').includes('json');
    if (res.status === 404 && isJson) {
      const body = (await res.json()) as BartecAddressResponse;
      if (body.success === false) return [];
    }
    if (!res.ok || !isJson) throw new Error(`Lichfield: address lookup HTTP ${res.status} (${redactUrl(url)})`);
    const body = (await res.json()) as BartecAddressResponse;
    if (body.success === false) throw new Error('Lichfield: address lookup reported failure');
    return bartecToAddresses(body, postcode);
  },

  async getCollections(address: BinAddress): Promise<BinCollection[]> {
    if (!/^\d+$/.test(address.uprn)) throw new Error('Lichfield: invalid UPRN');
    const url = `${BASE}/homepage/6/bin-collection-dates?uprn=${address.uprn}`;
    const res = await safeFetch(url, { tag: TAG });
    if (!res?.ok) throw new Error(`Lichfield: collection page HTTP ${res?.status ?? 'error'} (${redactUrl(url)})`);
    return parseLichfieldTasks(await res.text());
  },
};
