/**
 * Horsham District Council bin day adapter.
 * GSS: E07000227
 *
 * The "Personalised Bin Calendar" lives on satellite.horsham.gov.uk, a small
 * classic-ASP app (the main www site sits behind a bot check, this host does
 * not). Two plain form posts, no session needed:
 *
 *   1. POST /environment/refuse/cal2.asp         App=<postcode>&Submit=Search
 *        → <select name="uprn"> with one <option value='<UPRN>'> per address,
 *          or "Sorry, no records found" for an unknown postcode
 *   2. POST /environment/refuse/cal_details.asp  uprn=<UPRN>
 *        → <table class='collectionDates'> rows: day | dd/mm/yyyy | a list of
 *          <span class='bullet <colour>'></span><span class='text'>Bin name</span>
 *
 * Rows already reflect holiday changes (shown in bold by the council). The
 * calendar runs about a year ahead; past rows are dropped.
 */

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
import { decodeHtmlText, londonToday } from './_localgov-strict';

const GSS_CODE = 'E07000227';
const BASE = 'https://satellite.horsham.gov.uk/environment/refuse';
const SEARCH_URL = `${BASE}/cal2.asp`;
const DETAILS_URL = `${BASE}/cal_details.asp`;
const TAG = 'horsham';

async function postForm(url: string, form: Record<string, string>): Promise<string> {
  const res = await safeFetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded', Referer: SEARCH_URL },
    body: new URLSearchParams(form).toString(),
    timeoutMs: 25_000,
    tag: TAG,
  });
  if (!res) throw new Error(`Horsham bins unreachable (${redactUrl(url)})`);
  if (!res.ok) throw new Error(`Horsham bins HTTP ${res.status} (${redactUrl(url)})`);
  return res.text();
}

/** Read the address list from the search results page. */
export function parseAddressOptions(html: string, postcode: string): BinAddress[] {
  const select = /<select[^>]*name=["']?uprn["']?[^>]*>([\s\S]*?)<\/select>/i.exec(html);
  if (!select) {
    if (/no records found/i.test(html)) return [];
    throw new Error('Horsham bins: unexpected search page');
  }
  const out: BinAddress[] = [];
  const seen = new Set<string>();
  const tail = new RegExp(`\\s*${postcode.replace(/\s+/g, '\\s*')}\\s*$`, 'i');
  const re = /<option[^>]*value=["'](\d+)["'][^>]*>([\s\S]*?)<\/option>/gi;
  for (let m = re.exec(select[1]); m; m = re.exec(select[1])) {
    const uprn = m[1];
    if (seen.has(uprn)) continue;
    const display = decodeHtmlText(m[2]).replace(tail, '').trim();
    if (!display) continue;
    seen.add(uprn);
    out.push({ uprn, display, postcode });
  }
  return out;
}

function colourFor(bulletClass: string, name: string): string {
  const fromClass = bulletClass.split(/\s+/).find(c => c && c !== 'bullet');
  if (fromClass) return fromClass.toLowerCase();
  const m = /\b(green|blue|brown|orange|black|grey|purple)\b/i.exec(name);
  return m ? m[1].toLowerCase() : 'unknown';
}

function binTypeFor(name: string): BinCollection['bin_type'] {
  if (/refuse|non-recycl/i.test(name)) return 'general';
  return inferBinType(name);
}

/** Turn the calendar table into upcoming collections (London time). */
export function parseCalendar(html: string, now: Date = new Date()): BinCollection[] {
  const table = /<table[^>]*class=["']?collectionDates[\s\S]*?(?:<\/table>|$)/i.exec(html);
  if (!table) {
    if (/no collection|not found|no records/i.test(html)) return [];
    throw new Error('Horsham bins: unexpected calendar page');
  }
  const today = londonToday(now);
  const out: BinCollection[] = [];
  const rows = table[0].split(/<tr\b/i).slice(1);
  for (const row of rows) {
    const cells = row.split(/<td\b/i).slice(1);
    if (cells.length < 3) continue;
    const dateText = decodeHtmlText(`<td${cells[1]}`);
    const date = parseUkDate(dateText, now);
    if (!date || date < today) continue;
    const changed = /<strong/i.test(cells[0]) || /<strong/i.test(cells[1]);
    const itemRe = /<span[^>]*class=["']bullet([^"']*)["'][^>]*>\s*<\/span>\s*<span[^>]*class=["']text["'][^>]*>([\s\S]*?)<\/span>/gi;
    for (let m = itemRe.exec(cells[2]); m; m = itemRe.exec(cells[2])) {
      const name = decodeHtmlText(m[2]);
      if (!name) continue;
      out.push({
        bin_type: binTypeFor(name),
        date,
        colour: colourFor(m[1].trim(), name),
        frequency: /food/i.test(name) ? 'weekly' : 'fortnightly',
        notes: changed ? `${name} (changed date)` : name,
      });
    }
  }
  return dedupeCollections(out).sort((a, b) => a.date.localeCompare(b.date));
}

export const horshamAdapter: BinAdapter = {
  async lookupAddresses(rawPostcode: string): Promise<BinAddress[]> {
    const postcode = normalisePostcode(rawPostcode);
    const html = await postForm(SEARCH_URL, { App: postcode, Submit: 'Search' });
    return parseAddressOptions(html, postcode);
  },

  async getCollections(address: BinAddress): Promise<BinCollection[]> {
    const uprn = String(address.uprn).trim();
    if (!/^\d+$/.test(uprn)) throw new Error('Horsham bins: invalid UPRN');
    const html = await postForm(DETAILS_URL, { uprn });
    return parseCalendar(html);
  },
};

export { GSS_CODE as HORSHAM_GSS_CODE };
