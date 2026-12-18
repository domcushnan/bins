/**
 * Cannock Chase District Council bin day adapter.
 * GSS: E07000192
 *
 * The council's "Bin Collection Dates" page is a small app on
 * ccdc.opendata.onl (Interact AdaptorLogic). Its script makes two form POSTs
 * to the same endpoint, both answering XML:
 *
 *   1. POST /DynamicCall.dll  Method=PostcodeProperties&Postcode=<pc>
 *        → <Properties><Property><UPRN/><Address/>…</Property></Properties>
 *          (Address is multi-line, ending with the postcode)
 *   2. POST /DynamicCall.dll  Method=CollectionDates&Postcode=<pc>&UPRN=<uprn>
 *        → <Collections><Collection><Service>Refuse Collection Service</Service>
 *          <Date>22/12/2026 00:00:00</Date>…</Collection>…</Collections>
 *          ErrorCode 6 ("No results returned") means no rounds for the property.
 *
 * The page itself labels refuse as the green bin, recycling as blue and garden
 * waste as brown. Past dates (London time) are dropped.
 */

import type { BinAdapter } from './base';
import type { BinAddress, BinCollection } from '../types';
import {
  assertNotBlocked,
  dedupeCollections,
  normalisePostcode,
  parseUkDate,
  safeFetch,
} from '../parsing';
import { decodeHtmlText, londonToday } from './_localgov-strict';

export const GSS_CODE = 'E07000192';
const ENDPOINT = 'https://ccdc.opendata.onl/DynamicCall.dll';
const REFERER = 'https://ccdc.opendata.onl/CCDC_WasteCollection';
const TAG = 'Cannock Chase';

/** Upper-case postcode with a single space before the inward code. */
function spacedPostcode(raw: string): string {
  const s = normalisePostcode(raw).replace(/\s+/g, '');
  return s.length > 3 ? `${s.slice(0, -3)} ${s.slice(-3)}` : s;
}

function tagText(xml: string, name: string): string | null {
  const m = new RegExp(`<(?:\\w+:)?${name}>([\\s\\S]*?)</(?:\\w+:)?${name}>`, 'i').exec(xml);
  return m ? decodeHtmlText(m[1]) : null;
}

function blocks(xml: string, name: string): string[] {
  const re = new RegExp(`<(?:\\w+:)?${name}>([\\s\\S]*?)</(?:\\w+:)?${name}>`, 'gi');
  return [...xml.matchAll(re)].map(m => m[1]);
}

function rawTagText(xml: string, name: string): string | null {
  const m = new RegExp(`<${name}>([\\s\\S]*?)</${name}>`, 'i').exec(xml);
  return m ? m[1] : null;
}

/** Parse the PostcodeProperties XML into addresses. */
export function parseCannockChaseAddresses(xml: string, postcode: string): BinAddress[] {
  if (!/<Properties\s*\/>|<Properties>/i.test(xml)) {
    throw new Error(`${TAG}: unexpected address response`);
  }
  const out: BinAddress[] = [];
  const seen = new Set<string>();
  for (const prop of blocks(xml, 'Property')) {
    const uprn = (tagText(prop, 'UPRN') ?? '').trim();
    if (!/^\d+$/.test(uprn) || seen.has(uprn)) continue;
    seen.add(uprn);
    const raw = rawTagText(prop, 'Address') ?? '';
    const lines = raw
      .split(/\r?\n/)
      .map(l => decodeHtmlText(l))
      .filter(Boolean);
    // Drop the trailing postcode line; the postcode is kept separately.
    if (lines.length > 1 && /^[A-Z]{1,2}\d[A-Z\d]?\s*\d[A-Z]{2}$/i.test(lines[lines.length - 1])) {
      lines.pop();
    }
    const display = lines
      .map(l => l.toLowerCase().replace(/\b([a-z])/g, c => c.toUpperCase()))
      .join(', ');
    out.push({ uprn, display: display || uprn, postcode });
  }
  return out;
}

function classify(service: string): Pick<BinCollection, 'bin_type' | 'colour'> {
  const s = service.toLowerCase();
  if (s.includes('garden')) return { bin_type: 'garden', colour: 'brown' };
  if (s.includes('food')) return { bin_type: 'food', colour: 'unknown' };
  if (s.includes('recycl')) return { bin_type: 'recycling', colour: 'blue' };
  if (s.includes('refuse')) return { bin_type: 'general', colour: 'green' };
  return { bin_type: 'other', colour: 'unknown' };
}

/** Parse the CollectionDates XML. ErrorCode 6 (no rounds) gives []; other errors throw. */
export function parseCannockChaseCollections(xml: string, now: Date = new Date()): BinCollection[] {
  const success = tagText(xml, 'SuccessFlag');
  if (success === null) throw new Error(`${TAG}: unexpected collections response`);
  if (success.toLowerCase() !== 'true') {
    if (tagText(xml, 'ErrorCode') === '6') return [];
    throw new Error(`${TAG}: collections service reported an error`);
  }
  const today = londonToday(now);
  const out: BinCollection[] = [];
  for (const c of blocks(xml, 'Collection')) {
    const service = tagText(c, 'Service') ?? '';
    const date = parseUkDate(tagText(c, 'Date') ?? '', now);
    if (!date || date < today) continue;
    const schedule = (tagText(c, 'Schedule') ?? '').toLowerCase();
    const frequency: BinCollection['frequency'] = schedule.includes('fort')
      ? 'fortnightly'
      : /^(mon|tue|wed|thu|fri|sat|sun)$/.test(schedule)
        ? 'weekly'
        : 'unknown';
    out.push({
      ...classify(service),
      date,
      frequency,
      notes: service.replace(/\s+Collection Service$/i, '').trim() || undefined,
    });
  }
  return dedupeCollections(out).sort((a, b) => a.date.localeCompare(b.date));
}

async function call(form: Record<string, string>): Promise<string> {
  const res = await safeFetch(ENDPOINT, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded',
      Accept: 'text/xml, application/xml, */*',
      Referer: REFERER,
    },
    body: new URLSearchParams(form).toString(),
    tag: TAG,
  });
  const body = res ? await res.text() : null;
  assertNotBlocked(res, body, TAG);
  if (!res!.ok) throw new Error(`${TAG}: ${form.Method} HTTP ${res!.status}`);
  return body ?? '';
}

export const cannockChaseAdapter: BinAdapter = {
  async lookupAddresses(rawPostcode: string): Promise<BinAddress[]> {
    const postcode = spacedPostcode(rawPostcode);
    const xml = await call({ Method: 'PostcodeProperties', Postcode: postcode });
    return parseCannockChaseAddresses(xml, postcode);
  },

  async getCollections(address: BinAddress): Promise<BinCollection[]> {
    if (!/^\d+$/.test(address.uprn)) throw new Error(`${TAG}: invalid UPRN`);
    const xml = await call({
      Method: 'CollectionDates',
      Postcode: spacedPostcode(address.postcode),
      UPRN: address.uprn,
    });
    return parseCannockChaseCollections(xml);
  },
};
