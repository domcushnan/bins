/**
 * Maldon District Council bin day adapter.
 * GSS: E07000074
 *
 * The council's waste pages link to its collection contractor's portal at
 * maldon.suez.co.uk/maldon, a server-rendered ASP.NET MVC app. Two plain GETs,
 * no session needed:
 *
 *   1. GET /maldon/AddressLookup/LookupAddresses?Search={postcode}
 *        → <select id="SelectedUprn"> whose option values are UPRNs, or a
 *          <div id="no-results"> when the postcode has no properties
 *   2. GET /maldon/ServiceSummary?uprn={uprn}
 *        → one .panel per service ("Refuse Collection", "Recycling", "Food",
 *          ...) with rows such as "Last Collection", "Next Collection"
 *          (dd/mm/yyyy) and "Normal Collection Schedule"
 *
 * Only the published "Next Collection" date of each service is used.
 */

import { load } from 'cheerio';
import type { BinAdapter } from './base';
import type { BinAddress, BinCollection } from '../types';
import {
  assertNotBlocked,
  dedupeCollections,
  inferColour,
  normalisePostcode,
  parseUkDate,
  redactUrl,
  safeFetch,
} from '../parsing';
import { londonToday } from './_localgov-strict';

const BASE = 'https://maldon.suez.co.uk/maldon';
const TAG = 'Maldon';

function clean(s: string): string {
  return s.replace(/\s+/g, ' ').trim();
}

/** Read the address options. Returns [] for the "not found" page; throws for anything else. */
export function parseMaldonAddresses(html: string, postcode: string): BinAddress[] {
  const $ = load(html);
  const select = $('select#SelectedUprn, select[name="SelectedUprn"]').first();
  if (!select.length) {
    if ($('#no-results').length) return [];
    throw new Error(`${TAG} bins: unexpected address lookup page`);
  }
  const tail = new RegExp(`,?\\s*${postcode.replace(/\s+/g, '\\s*')}\\s*$`, 'i');
  const seen = new Set<string>();
  const out: BinAddress[] = [];
  select.find('option').each((_, el) => {
    const uprn = ($(el).attr('value') ?? '').trim();
    if (!/^\d{4,13}$/.test(uprn) || seen.has(uprn)) return;
    const display = clean($(el).text()).replace(tail, '').trim();
    if (!display) return;
    seen.add(uprn);
    out.push({ uprn, display, postcode });
  });
  return out;
}

function binTypeFor(service: string): BinCollection['bin_type'] {
  if (/food/i.test(service)) return 'food';
  if (/garden|green waste|^green$/i.test(service)) return 'garden';
  if (/recycl/i.test(service)) return 'recycling';
  if (/glass/i.test(service)) return 'glass';
  if (/clinical/i.test(service)) return 'clinical';
  if (/refuse|rubbish|residual|general|domestic/i.test(service)) return 'general';
  return 'other';
}

function colourFor(type: BinCollection['bin_type'], service: string): string {
  if (type === 'general') return 'grey';
  if (type === 'recycling') return 'pink';
  return inferColour(service);
}

/** Parse the service summary into upcoming collections (London today onward). */
export function parseMaldonSummary(html: string, now: Date = new Date()): BinCollection[] {
  const $ = load(html);
  if (!/Service Summary/i.test($('h1').first().text())) {
    throw new Error(`${TAG} bins: unexpected service summary page`);
  }
  const today = londonToday(now);
  const out: BinCollection[] = [];
  $('.panel').each((_, panel) => {
    const service = clean($(panel).find('.panel-title').first().text());
    if (!service) return;
    $(panel).find('.row').each((__, row) => {
      const cols = $(row).children('div');
      if (cols.length < 2 || !/next collection/i.test(cols.eq(0).text())) return;
      const date = parseUkDate(clean(cols.eq(1).text()), now);
      if (!date || date < today) return;
      const bin_type = binTypeFor(service);
      out.push({
        bin_type,
        date,
        colour: colourFor(bin_type, service),
        frequency: 'unknown',
        dateSource: 'council',
        notes: service,
      });
    });
  });
  return dedupeCollections(out).sort((a, b) => a.date.localeCompare(b.date));
}

async function getPage(url: string): Promise<string> {
  const res = await safeFetch(url, { tag: TAG });
  const body = res ? await res.text() : null;
  assertNotBlocked(res, body, TAG);
  if (!res || !res.ok || body === null) {
    throw new Error(`${TAG} bins HTTP ${res?.status ?? 'no response'} (${redactUrl(url)})`);
  }
  return body;
}

export const maldonAdapter: BinAdapter = {
  async lookupAddresses(postcode: string): Promise<BinAddress[]> {
    const pc = normalisePostcode(postcode);
    const url = `${BASE}/AddressLookup/LookupAddresses?Search=${encodeURIComponent(pc)}`;
    return parseMaldonAddresses(await getPage(url), pc);
  },

  async getCollections(address: BinAddress): Promise<BinCollection[]> {
    if (!/^\d{4,13}$/.test(address.uprn)) throw new Error(`${TAG} bins: invalid UPRN`);
    const url = `${BASE}/ServiceSummary?uprn=${encodeURIComponent(address.uprn)}`;
    return parseMaldonSummary(await getPage(url));
  },
};
