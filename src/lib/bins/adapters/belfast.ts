/**
 * Belfast City Council (N09000003) bin day adapter.
 *
 * ASP.NET WebForms page at
 *   https://online.belfastcity.gov.uk/find-bin-collection-day/Default.aspx
 * Plain HTTP, three requests sharing the session cookie and carrying the
 * page's hidden __VIEWSTATE / __EVENTVALIDATION fields forward:
 *
 *   1. GET the page.
 *   2. POST Postcode_textbox + AddressLookup_button
 *      → <select name="ctl00$MainContent$lstAddresses"> of {property id, address}.
 *   3. POST lstAddresses=<id> + SelectAddress_button
 *      → table: Type of bin | Day(s) | How often? | Next collection ("Wed Dec 23 2026").
 *
 * Only the next published date per bin is available. The separate holiday
 * arrangements page overrides regular collection days.
 *
 * Event validation only accepts an address id that the postcode search just
 * listed, so getCollections repeats steps 1-2 with address.postcode first.
 */

import { londonDateKey } from '../collection-time';
import type { BinAdapter } from './base';
import type { BinAddress, BinCollection } from '../types';
import { inferFrequency, normalisePostcode, safeFetch } from '../parsing';

export const GSS_CODE = 'N09000003';
const PAGE_URL = 'https://online.belfastcity.gov.uk/find-bin-collection-day/Default.aspx';
const TAG = 'BelfastAdapter';
const F = 'ctl00$MainContent$';


interface Page { html: string; cookie: string }

function decodeEntities(s: string): string {
  return s
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCharCode(parseInt(n, 16)))
    .replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
    .replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&');
}

/** All <input type="hidden"> name/value pairs (ViewState etc.). */
export function hiddenFields(html: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const m of html.matchAll(/<input\b[^>]*>/gi)) {
    const tag = m[0];
    if (!/type="hidden"/i.test(tag)) continue;
    const name = tag.match(/\bname="([^"]*)"/i)?.[1];
    if (!name) continue;
    out[name] = decodeEntities(tag.match(/\bvalue="([^"]*)"/i)?.[1] ?? '');
  }
  return out;
}

async function request(cookie: string, form?: Record<string, string>): Promise<Page | null> {
  const res = await safeFetch(PAGE_URL, {
    method: form ? 'POST' : 'GET',
    headers: {
      'Accept': 'text/html',
      ...(cookie ? { 'Cookie': cookie } : {}),
      ...(form ? { 'Content-Type': 'application/x-www-form-urlencoded', 'Referer': PAGE_URL } : {}),
    },
    body: form ? new URLSearchParams(form).toString() : undefined,
    tag: TAG,
  });
  if (!res) return null;
  if (!res.ok) {
    console.warn(`[${TAG}] HTTP ${res.status}`);
    return null;
  }
  const set = res.headers.getSetCookie?.() ?? [];
  const next = set.length ? set.map(c => c.split(';')[0]).join('; ') : cookie;
  return { html: await res.text(), cookie: next };
}

async function searchPostcode(postcode: string): Promise<Page | null> {
  const first = await request('');
  if (!first) return null;
  return request(first.cookie, {
    ...hiddenFields(first.html),
    [`${F}searchBy_radio`]: 'P',
    [`${F}Postcode_textbox`]: postcode,
    [`${F}AddressLookup_button`]: 'Find address',
  });
}

/** Parse the lstAddresses <select> into addresses. */
export function parseBelfastAddresses(html: string, postcode: string): BinAddress[] {
  const select = html.match(/<select[^>]*name="ctl00\$MainContent\$lstAddresses"[^>]*>([\s\S]*?)<\/select>/i);
  if (!select) return [];
  const out: BinAddress[] = [];
  for (const m of select[1].matchAll(/<option[^>]*value="([^"]*)"[^>]*>([\s\S]*?)<\/option>/gi)) {
    const id = m[1].trim();
    const display = decodeEntities(m[2].replace(/<[^>]+>/g, '')).replace(/\s+/g, ' ').trim();
    if (!id || !/^\d+$/.test(id) || !display) continue;
    out.push({ uprn: id, display, postcode });
  }
  return out;
}

const MONTHS: Record<string, number> = {
  jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12,
};

/** "Wed Dec 23 2026" → "2026-12-23". */
export function parseBelfastDate(raw: string): string | null {
  const m = raw.match(/([A-Za-z]{3})[a-z]*\s+(\d{1,2}),?\s+(\d{4})/);
  if (!m) return null;
  const month = MONTHS[m[1].toLowerCase()];
  if (!month) return null;
  const d = new Date(Date.UTC(+m[3], month - 1, +m[2]));
  if (d.getUTCMonth() !== month - 1) return null;
  return d.toISOString().slice(0, 10);
}

function classify(label: string): { bin_type: BinCollection['bin_type']; colour: string } {
  if (/glass/i.test(label)) return { bin_type: 'glass', colour: 'purple' };
  if (/general|residual|black/i.test(label)) return { bin_type: 'general', colour: 'black' };
  if (/compost|garden|food|organic|brown/i.test(label)) return { bin_type: 'garden', colour: 'brown' };
  if (/recycl|blue/i.test(label)) return { bin_type: 'recycling', colour: 'blue' };
  if (/box/i.test(label)) return { bin_type: 'recycling', colour: 'unknown' };
  return { bin_type: 'other', colour: 'unknown' };
}

// https://www.belfastcity.gov.uk/council/holiday-arrangements
// Bryson kerbside boxes and council bins have different Christmas dates.
function holidayDate(date:string,label:string) {
  if(date==='2027-01-01') return '2027-01-02';
  if(date!=='2026-12-25') return date;
  if(/bryson|recycling box/i.test(label)) return '2026-12-27';
  if(/bin/i.test(label)) return '2026-12-19';
  return null;
}

/** Parse the bin results table (header row skipped). */
export function parseBelfastCollections(html: string, now=new Date()): BinCollection[] {
  const today = londonDateKey(now);
  const table = html.match(/<table[^>]*>[\s\S]*?Type of bin[\s\S]*?<\/table>/i);
  if (!table) return [];
  const out: BinCollection[] = [];
  for (const row of table[0].matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/gi)) {
    const cells = [...row[1].matchAll(/<td[^>]*>([\s\S]*?)<\/td>/gi)]
      .map(c => decodeEntities(c[1].replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim());
    if (cells.length < 4) continue;
    const [label, day, often, next] = cells;
    const printed = parseBelfastDate(next);
    const date = printed && holidayDate(printed,label);
    if (!date || date<today) continue;
    const { bin_type, colour } = classify(label);
    const frequency = inferFrequency(often);
    const notes = day ? `${label} (${day})` : label;
    out.push({ bin_type, date, colour, frequency, notes, dateSource:date===printed?'council':'holiday' });
  }
  return out.sort((a, b) => a.date.localeCompare(b.date));
}

async function lookupAddresses(postcode: string): Promise<BinAddress[]> {
  const pc = normalisePostcode(postcode);
  const page = await searchPostcode(pc);
  return page ? parseBelfastAddresses(page.html, pc) : [];
}

async function getCollections(address: BinAddress): Promise<BinCollection[]> {
  const pc = normalisePostcode(address.postcode);
  const list = await searchPostcode(pc);
  if (!list) return [];
  if (!parseBelfastAddresses(list.html, pc).some(a => a.uprn === address.uprn)) {
    console.warn(`[${TAG}] address id not listed for its postcode`);
    return [];
  }
  const result = await request(list.cookie, {
    ...hiddenFields(list.html),
    [`${F}searchBy_radio`]: 'P',
    [`${F}Postcode_textbox`]: pc,
    [`${F}lstAddresses`]: address.uprn,
    [`${F}SelectAddress_button`]: 'Select address',
  });
  return result ? parseBelfastCollections(result.html) : [];
}

export const belfastAdapter: BinAdapter = { lookupAddresses, getCollections };
export { GSS_CODE as BELFAST_GSS_CODE };
