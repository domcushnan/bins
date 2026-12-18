/**
 * Wychavon District Council bin day adapter.
 * GSS: E07000238
 *
 * The council's "Bin Round Lookup" runs on selfservice.wychavon.gov.uk:
 *
 *   lookupAddresses
 *     GET /sw2AddressLookupWS/jaxrs/PostCode?simple=T&pcode=<PC>&authority=WDC&historical=
 *       → { jArray: [{ UPRN, Address_Short }, ...] }
 *         or { jArray: [{ norecsmsg: "No Records Found" }] }
 *
 *   getCollections
 *     POST /wdcroundlookup/HandleSearchScreen  (the lookup form: postcode,
 *       alAddrsel=<uprn>, txtPage=std, ...)
 *       → "Upcoming collections" table, one row per stream: a bin image whose
 *         alt names the bin ("Black wheelie bin"), the stream name, then the
 *         next dates as "Wednesday 23/12/2026".
 *
 * Properties the round system does not know come back to the search screen
 * with no error flag; those have no collections. The page's own error flag
 * (errstatus=TRUE) means the round service is down, so that throws.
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

export const WYCHAVON_GSS_CODE = 'E07000238';
type Authority = 'WDC' | 'MHDC' | 'WCC';
const hosts = {
  WDC: 'selfservice.wychavon.gov.uk',
  MHDC: 'swict.malvernhills.gov.uk',
  WCC: 'selfserve.worcester.gov.uk',
};

// These property dashboards can still display the normal Friday over Christmas.
// https://www.malvernhills.gov.uk/component/fileman/?container=fileman-files&folder=&itemless=1&name=Christmas+Domestic+Collection+2026.pdf&routed=1&view=file
// https://www.worcester.gov.uk/news/when-to-put-your-bins-out-this-christmas-3
export function holidayDate(authority: Authority, type: BinCollection['bin_type'], date: string) {
  if (authority === 'WDC') return date;
  const food = authority === 'MHDC' && type === 'food';
  if (date === '2026-12-25' && (food || type === 'recycling')) return '2026-12-28';
  if (date === '2026-12-28' && authority === 'MHDC' && (food || type === 'general')) return '2026-12-27';
  if (date === '2027-01-01' && (food || type === 'general')) {
    return authority === 'MHDC' ? '2027-01-03' : '2027-01-04';
  }
  return date;
}

interface WychavonAddressRow {
  UPRN?: string | number;
  Address_Short?: string;
  Historical?: boolean;
  norecsmsg?: string;
}

// ── Parsing (exported for tests) ──────────────────────────────────────────────

export function parseWychavonAddresses(body: unknown, postcode: string): BinAddress[] {
  const rows = (body as { jArray?: unknown } | null)?.jArray;
  if (!Array.isArray(rows)) throw new Error('Wychavon: unexpected address lookup response');
  const out: BinAddress[] = [];
  for (const r of rows as WychavonAddressRow[]) {
    if (r.norecsmsg || r.Historical === true) continue;
    const uprn = String(r.UPRN ?? '').trim();
    const display = String(r.Address_Short ?? '').trim();
    if (!/^\d+$/.test(uprn) || !display) continue;
    out.push({ uprn, display, postcode });
  }
  return out;
}

function binType(name: string): BinCollection['bin_type'] {
  if (/food/i.test(name)) return 'food';
  if (/garden/i.test(name)) return 'garden';
  if (/glass/i.test(name)) return 'glass';
  if (/non-recyclable|refuse|rubbish|general|residual/i.test(name)) return 'general';
  if (/recycl/i.test(name)) return 'recycling';
  return 'other';
}

function colourFrom(alt: string, type: BinCollection['bin_type']): string {
  const m = /^(black|green|brown|blue|grey|purple|red)\b/i.exec(alt.trim());
  if (m) return m[1].toLowerCase();
  switch (type) {
    case 'general': return 'black';
    case 'recycling': return 'green';
    case 'garden': return 'brown';
    default: return 'unknown';
  }
}

export function parseWychavonCollections(html: string, now: Date = new Date(), authority: Authority = 'WDC'): BinCollection[] {
  const tableStart = html.search(/(?:Upcoming|Next) collections?/i);
  if (tableStart < 0) {
    if (/id="errstatus"[^>]*value="TRUE"/i.test(html)) {
      throw new Error('Wychavon: round lookup service is unavailable');
    }
    if (/sw2(?:WDC|MHDC|WCC)BinLookupFrm|name="alAddrsel"/i.test(html)) return [];
    throw new Error('Wychavon: unexpected collections page');
  }
  const today = londonToday(now);
  const tableEnd = html.indexOf('</table>', tableStart);
  const table = html.slice(tableStart, tableEnd < 0 ? undefined : tableEnd);
  const out: BinCollection[] = [];
  for (const row of table.matchAll(/<tr\b[^>]*>([\s\S]*?)<\/tr>/gi)) {
    const cells = [...row[1].matchAll(/<td\b[^>]*>([\s\S]*?)<\/td>/gi)].map(c => c[1]);
    if (cells.length < 3) continue;
    const alt = decodeHtmlText(/\balt="([^"]*)"/i.exec(cells[0])?.[1] ?? '');
    // The stream name is the cell's first line; drop any info box after it.
    const name = decodeHtmlText(cells[1].split(/<div\b/i)[0]);
    const type = binType(name);
    for (const d of cells[2].matchAll(/(\d{1,2}\/\d{1,2}\/\d{4})/g)) {
      const scheduled = parseUkDate(d[1]);
      const date = scheduled && holidayDate(authority, type, scheduled);
      if (!date || date < today) continue;
      out.push({
        bin_type: type,
        date,
        colour: colourFrom(authority === 'WDC' ? alt : '', type),
        frequency: authority === 'WDC' ? 'fortnightly' : 'unknown',
        notes: name.replace(/\s+collection$/i, '') || undefined,
      });
    }
  }
  return dedupeCollections(out).sort((a, b) => a.date.localeCompare(b.date));
}

// ── Adapter ───────────────────────────────────────────────────────────────────

function roundAdapter(authority: Authority): BinAdapter {
  const base = 'https://' + hosts[authority];
  const ADDRESS_URL = base + '/sw2AddressLookupWS/jaxrs/PostCode';
  const SEARCH_URL = base + '/' + authority.toLowerCase() + 'roundlookup/HandleSearchScreen';
  const TAG = authority === 'WDC' ? 'wychavon' : authority.toLowerCase();
  const NAME = hosts[authority];
  return {
    async lookupAddresses(rawPostcode: string): Promise<BinAddress[]> {
      const postcode = normalisePostcode(rawPostcode);
      const qs = new URLSearchParams({ simple: 'T', pcode: postcode, authority, historical: '' });
      const res = await safeFetch(`${ADDRESS_URL}?${qs}`, {
        headers: { Accept: 'application/json' },
        tag: TAG,
      });
      const body = res ? await res.text() : null;
      assertNotBlocked(res, body, NAME);
      if (!res!.ok) throw new Error(`Wychavon address lookup HTTP ${res!.status} (${redactUrl(ADDRESS_URL)})`);
      let parsed: unknown;
      try {
        parsed = JSON.parse(body ?? '');
      } catch {
        throw new Error('Wychavon: address lookup did not return JSON');
      }
      return parseWychavonAddresses(parsed, postcode);
    },

    async getCollections(address: BinAddress): Promise<BinCollection[]> {
      if (!/^\d+$/.test(address.uprn)) throw new Error('Wychavon: invalid UPRN');
      const form = new URLSearchParams({
        nmalAddrtxt: normalisePostcode(address.postcode ?? ''),
        alAddrsel: address.uprn,
        txtPage: 'std',
        txtSearchPerformedFlag: 'false',
        futuredate: '',
        ...(authority === 'WDC' ? {errstatus: ''} : {}),
        address: '',
        btnSubmit: 'Next',
      });
      const res = await safeFetch(SEARCH_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: form.toString(),
        tag: TAG,
      });
      const body = res ? await res.text() : null;
      assertNotBlocked(res, body, NAME);
      if (!res!.ok) throw new Error(`Wychavon round lookup HTTP ${res!.status} (${redactUrl(SEARCH_URL)})`);
      return parseWychavonCollections(body ?? '', new Date(), authority);
    },
  };
}

export const wychavonAdapter = roundAdapter('WDC');
export const worcesterAdapter = roundAdapter('WCC');
export const malvernHillsAdapter = roundAdapter('MHDC');
