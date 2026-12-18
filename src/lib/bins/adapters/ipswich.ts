/**
 * Ipswich Borough Council bin day adapter.
 * GSS: E07000202
 *
 * Ipswich publishes collection days per street (or street section), not per
 * property. app.ipswich.gov.uk/bin-collection/ takes a street name:
 *
 *   1. GET  /bin-collection/  → the search form; its input carries the full
 *      list of known street names in a `data-autocomplete` JSON attribute
 *   2. POST /bin-collection/  street-name=<street>
 *        → 302 to /bin-collection/weeks/<id> when the street has one schedule,
 *          or a results page linking each section ("Alan Road: 1 to 21")
 *   3. GET  /bin-collection/weeks/<id>
 *        → "Upcoming collections": a <dl> of dated entries, each listing the
 *          bins "To be collected" (and sometimes ones that will not be)
 *
 * The site has no postcode search, so lookupAddresses turns the postcode into
 * a location (api.postcodes.io), asks photon.komoot.io for named streets
 * nearby, keeps those the council knows, and offers each street section as
 * an "address". The stored id is the schedule path, e.g. "weeks/10".
 */

import type { BinAdapter } from './base';
import type { BinAddress, BinCollection } from '../types';
import { normalisePostcode, parseUkDate, safeFetch } from '../parsing';

const GSS_CODE = 'E07000202';
const TAG = 'ipswich';
const SITE = 'https://app.ipswich.gov.uk';
const SEARCH_URL = `${SITE}/bin-collection/`;
const STREET_RADIUS_KM = 0.3;
const MAX_STREETS = 6;

function decode(s: string): string {
  return s
    .replace(/<[^>]+>/g, ' ')
    .replace(/&quot;/g, '"')
    .replace(/&#0?39;|&apos;/g, "'")
    .replace(/&amp;/g, '&')
    .replace(/&nbsp;/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function normName(s: string): string {
  return s.toLowerCase().replace(/[^a-z0-9]/g, '');
}

function londonToday(now: Date): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Europe/London', year: 'numeric', month: '2-digit', day: '2-digit',
  }).format(now);
}

/** The street names offered by the search form's autocomplete. */
export function parseIpswichStreetList(html: string): string[] {
  const m = /id="street-name"[^>]*data-autocomplete="([^"]*)"|data-autocomplete="([^"]*)"[^>]*id="street-name"/.exec(html);
  const raw = m?.[1] ?? m?.[2];
  if (!raw) return [];
  try {
    const json = raw.replace(/&quot;/g, '"').replace(/&#0?39;|&apos;/g, "'").replace(/&amp;/g, '&');
    const list: unknown = JSON.parse(json);
    return Array.isArray(list) ? list.filter((s): s is string => typeof s === 'string') : [];
  } catch {
    return [];
  }
}

/** Section links on a search results page: [{ path: "weeks/10", label }]. */
export function parseIpswichSections(html: string): Array<{ path: string; label: string }> {
  const out: Array<{ path: string; label: string }> = [];
  const re = /<a href="\/bin-collection\/(weeks\/\d+)">([\s\S]*?)<\/a>/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(html))) out.push({ path: m[1], label: decode(m[2]) });
  return out;
}

function streamFor(cls: string, text: string): Pick<BinCollection, 'bin_type' | 'colour' | 'frequency'> {
  const s = `${cls} ${text}`;
  if (/food/i.test(s)) return { bin_type: 'food', colour: 'unknown', frequency: 'weekly' };
  if (/garden|brown/i.test(s)) return { bin_type: 'garden', colour: 'brown', frequency: 'fortnightly' };
  if (/glass/i.test(s)) return { bin_type: 'glass', colour: 'unknown', frequency: 'unknown' };
  if (/recycl/i.test(s)) {
    const colour = /\b(blue|green)\b/i.exec(s)?.[1]?.toLowerCase() ?? 'unknown';
    return { bin_type: 'recycling', colour, frequency: 'fortnightly' };
  }
  if (/refuse|black|general|rubbish/i.test(s)) return { bin_type: 'general', colour: 'black', frequency: 'fortnightly' };
  return { bin_type: 'other', colour: 'unknown', frequency: 'unknown' };
}

export function parseIpswichSchedule(html: string, now: Date = new Date()): BinCollection[] {
  const today = londonToday(now);
  const out: BinCollection[] = [];
  const entries = html.split('<dt class="ibc-calendar-entry">').slice(1);
  for (const entry of entries) {
    const day = /ibc-calendar-entry__date">\s*(\d{1,2})/.exec(entry)?.[1];
    const monthYear = decode(/ibc-calendar-entry__month">([\s\S]*?)<\/div>/.exec(entry)?.[1] ?? '');
    if (!day || !monthYear) continue;
    const date = parseUkDate(`${day} ${monthYear}`, now);
    if (!date || date < today) continue;
    const dd = entry.split('</dt>')[1] ?? '';
    const collected = /To be collected:[\s\S]*?<ul>([\s\S]*?)<\/ul>/i.exec(dd)?.[1] ?? '';
    const re = /<li(?:\s+class="([^"]*)")?>([\s\S]*?)<\/li>/g;
    let m: RegExpExecArray | null;
    while ((m = re.exec(collected))) {
      const text = decode(m[2]);
      if (!text) continue;
      out.push({ ...streamFor(m[1] ?? '', text), date, notes: text });
    }
  }
  // Two recycling bins can share a date, so dedupe on the bin's own name.
  const seen = new Set<string>();
  return out
    .filter(c => !seen.has(`${c.date}|${c.notes}`) && seen.add(`${c.date}|${c.notes}`) !== undefined)
    .sort((a, b) => a.date.localeCompare(b.date));
}

async function fetchText(url: string, init: RequestInit = {}): Promise<Response> {
  const res = await safeFetch(url, { ...init, tag: TAG, redirect: 'manual' });
  if (!res) throw new Error('Ipswich bin lookup: request failed');
  return res;
}

async function streetList(): Promise<string[]> {
  const res = await fetchText(SEARCH_URL, { headers: { Accept: 'text/html' } });
  if (!res.ok) throw new Error(`Ipswich bin lookup: search page HTTP ${res.status}`);
  const list = parseIpswichStreetList(await res.text());
  if (list.length === 0) throw new Error('Ipswich bin lookup: no street list on search page');
  return list;
}

async function nearbyStreets(postcode: string): Promise<string[]> {
  const pio = await safeFetch(`https://api.postcodes.io/postcodes/${encodeURIComponent(postcode)}`, {
    tag: TAG, timeoutMs: 8_000,
  });
  if (pio?.status === 404) return [];
  if (!pio?.ok) throw new Error(`Ipswich bin lookup: postcode lookup HTTP ${pio?.status ?? 'error'}`);
  const loc = (await pio.json().catch(() => null)) as { result?: { latitude?: number; longitude?: number } } | null;
  const lat = loc?.result?.latitude;
  const lon = loc?.result?.longitude;
  if (typeof lat !== 'number' || typeof lon !== 'number') return [];

  const res = await safeFetch(
    `https://photon.komoot.io/reverse?lat=${lat}&lon=${lon}&layer=street&radius=${STREET_RADIUS_KM}&limit=${MAX_STREETS * 2}`,
    { headers: { Accept: 'application/json' }, tag: TAG, timeoutMs: 8_000 },
  );
  if (!res?.ok) throw new Error(`Ipswich bin lookup: street search HTTP ${res?.status ?? 'error'}`);
  const geo = (await res.json().catch(() => null)) as { features?: Array<{ properties?: { name?: string } }> } | null;
  const names: string[] = [];
  for (const f of geo?.features ?? []) {
    const name = f.properties?.name?.trim();
    if (name && !names.some(n => normName(n) === normName(name))) names.push(name);
  }
  return names;
}

/** Search one street; returns its schedule sections. */
async function sectionsFor(street: string): Promise<Array<{ path: string; label: string }>> {
  const res = await fetchText(SEARCH_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'text/html', Referer: SEARCH_URL },
    body: new URLSearchParams({ 'street-name': street, 'submit-button': '' }).toString(),
  });
  if (res.status >= 300 && res.status < 400) {
    const loc = res.headers.get('location') ?? '';
    const path = /\/bin-collection\/(weeks\/\d+)/.exec(loc)?.[1];
    return path ? [{ path, label: street }] : [];
  }
  if (!res.ok) throw new Error(`Ipswich bin lookup: street search HTTP ${res.status}`);
  return parseIpswichSections(await res.text());
}

export const ipswichAdapter: BinAdapter = {
  async lookupAddresses(rawPostcode: string): Promise<BinAddress[]> {
    const postcode = normalisePostcode(rawPostcode);
    const [known, nearby] = await Promise.all([streetList(), nearbyStreets(postcode)]);
    const byName = new Map(known.map(s => [normName(s), s]));
    const streets: string[] = [];
    for (const n of nearby) {
      const s = byName.get(normName(n));
      if (s && !streets.includes(s)) streets.push(s);
      if (streets.length >= MAX_STREETS) break;
    }
    const perStreet = await Promise.all(streets.map(sectionsFor));
    const seen = new Set<string>();
    const out: BinAddress[] = [];
    for (const section of perStreet.flat()) {
      if (seen.has(section.path)) continue;
      seen.add(section.path);
      out.push({ uprn: section.path, display: `${section.label}, Ipswich`, postcode });
    }
    return out;
  },

  async getCollections(address: BinAddress): Promise<BinCollection[]> {
    const path = String(address.uprn).trim();
    if (!/^weeks\/\d+$/.test(path)) throw new Error('Ipswich bin lookup: invalid schedule id');
    const res = await fetchText(`${SITE}/bin-collection/${path}`, { headers: { Accept: 'text/html' } });
    if (!res.ok) throw new Error(`Ipswich bin lookup: schedule HTTP ${res.status}`);
    const html = await res.text();
    if (!html.includes('ibc-calendar')) throw new Error('Ipswich bin lookup: no calendar on schedule page');
    return parseIpswichSchedule(html);
  },
};

export { GSS_CODE as IPSWICH_GSS_CODE };
