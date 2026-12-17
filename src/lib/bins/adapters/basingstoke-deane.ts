/**
 * Basingstoke and Deane Borough Council bin day adapter.
 * GSS: E07000084
 *
 * The council's "When are my bins collected?" page (www.basingstoke.gov.uk/
 * bincollections) is an ASP.NET WebForms page with an address finder:
 *
 *   1. GET  /bincollections            → form with __VIEWSTATE etc.
 *   2. POST /rte.aspx?id=1270          → postback with the postcode in the
 *      address finder's search box; the reply lists addresses in a
 *      `lstStage2_SearchResults` <select>, option values "UPRN:{uprn}".
 *      An unknown postcode gets "Your search returned no results".
 *   3. Choosing an address makes the site set a `WhenAreMyBinsCollected`
 *      cookie holding the UPRN and render the schedule. A GET of
 *      /bincollections carrying that cookie renders the same schedule, so
 *      getCollections is a single request.
 *
 * The schedule has one `pnlCollections_{Service}` panel per service (Refuse,
 * Recycling, Glass, Food, GardenWaste) with a frequency ("collected
 * <strong>fortnightly</strong>") and a <ul> of dates such as
 * "Monday, 28 December 2026 (Christmas and New Year rescheduling)".
 * If the contractor's system fails, the page shows its own error box instead;
 * we throw on that.
 */

import type { BinAdapter } from './base';
import type { BinAddress, BinCollection } from '../types';
import { dedupeCollections, normalisePostcode, parseUkDate, safeFetch } from '../parsing';

const GSS_CODE = 'E07000084';
const ORIGIN = 'https://www.basingstoke.gov.uk';
const PAGE_URL = `${ORIGIN}/bincollections`;
const POSTBACK_URL = `${ORIGIN}/rte.aspx?id=1270`;
const FINDER = 'rteelem$ctl03$gapAddress';
const UPRN_COOKIE = 'WhenAreMyBinsCollected';
const TAG = 'basingstoke-deane';

function decodeEntities(s: string): string {
  return s
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&#0?39;|&apos;/gi, "'")
    .replace(/&quot;/gi, '"')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>');
}

function htmlToText(html: string): string {
  return decodeEntities(html.replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim();
}

/**
 * Hidden inputs (viewstate, event validation, ...) of the page's main
 * WebForms form only; the page also carries search and feedback forms whose
 * fields must not be posted with the address search.
 */
export function hiddenFields(html: string): Record<string, string> {
  const form = /<form[^>]*id="aspnetform"[^>]*>([\s\S]*?)<\/form>/i.exec(html);
  if (!form) return {};
  const out: Record<string, string> = {};
  for (const m of form[1].matchAll(/<input\b[^>]*>/gi)) {
    const tag = m[0];
    if (!/type="hidden"/i.test(tag)) continue;
    const name = /name="([^"]+)"/i.exec(tag)?.[1];
    if (!name) continue;
    out[decodeEntities(name)] = decodeEntities(/value="([^"]*)"/i.exec(tag)?.[1] ?? '');
  }
  return out;
}

/**
 * Addresses from the postback reply. [] for the page's own "no results"
 * message; throws if the page has neither, so a broken page isn't read as empty.
 */
export function parseAddressResults(html: string, postcode: string): BinAddress[] {
  const select = /<select[^>]*lstStage2_SearchResults[^>]*>([\s\S]*?)<\/select>/i.exec(html);
  if (!select) {
    if (/search returned no results/i.test(html)) return [];
    throw new Error('Basingstoke: unexpected address search page');
  }
  const out: BinAddress[] = [];
  const seen = new Set<string>();
  for (const m of select[1].matchAll(/<option[^>]*value="UPRN:(\d+)"[^>]*>([^<]*)/gi)) {
    const uprn = m[1];
    if (seen.has(uprn)) continue;
    seen.add(uprn);
    const display = decodeEntities(m[2]).replace(/\s+/g, ' ').trim();
    if (display) out.push({ uprn, display, postcode });
  }
  return out;
}

const SERVICES: Record<string, { bin_type: BinCollection['bin_type']; colour: string }> = {
  refuse: { bin_type: 'general', colour: 'grey' },
  recycling: { bin_type: 'recycling', colour: 'green' },
  glass: { bin_type: 'glass', colour: 'green' },
  food: { bin_type: 'food', colour: 'green' },
  gardenwaste: { bin_type: 'garden', colour: 'brown' },
  garden: { bin_type: 'garden', colour: 'brown' },
};

function frequencyFrom(text: string): BinCollection['frequency'] {
  if (/fortnight/i.test(text)) return 'fortnightly';
  if (/weekly/i.test(text)) return 'weekly';
  if (/month/i.test(text)) return 'monthly';
  return 'unknown';
}

function londonToday(now: Date): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Europe/London', year: 'numeric', month: '2-digit', day: '2-digit',
  }).format(now);
}

/** Upcoming collections from a rendered schedule page. */
export function parseSchedule(html: string, now: Date = new Date()): BinCollection[] {
  if (/error when trying to look up your collection details/i.test(html)) {
    throw new Error('Basingstoke: the council reported a lookup error');
  }
  const panels = html.split(/<div[^>]*id="[^"]*pnlCollections_/i).slice(1);
  if (panels.length === 0) throw new Error('Basingstoke: no collection panels on schedule page');

  const today = londonToday(now);
  const out: BinCollection[] = [];
  for (const panel of panels) {
    const key = /^([A-Za-z]+)/.exec(panel)?.[1]?.toLowerCase() ?? '';
    const title = htmlToText(/<h2[^>]*>([\s\S]*?)<\/h2>/i.exec(panel)?.[1] ?? key);
    const service = SERVICES[key] ?? { bin_type: 'other' as const, colour: 'unknown' };
    const frequency = frequencyFrom(/collected\s*<strong>([^<]*)<\/strong>/i.exec(panel)?.[1] ?? '');
    const list = /<ul[^>]*>([\s\S]*?)<\/ul>/i.exec(panel)?.[1] ?? '';
    for (const li of list.matchAll(/<li[^>]*>([\s\S]*?)<\/li>/gi)) {
      const text = htmlToText(li[1]);
      const dateText = /\d{1,2}\s+[A-Za-z]+\s+\d{4}/.exec(text)?.[0];
      const date = dateText ? parseUkDate(dateText, now) : null;
      if (!date || date < today) continue;
      const reason = /\(([^)]+)\)/.exec(text)?.[1];
      out.push({
        bin_type: service.bin_type,
        date,
        colour: service.colour,
        frequency,
        notes: reason ? `${title} (${reason})` : title,
      });
    }
  }
  return dedupeCollections(out).sort((a, b) => a.date.localeCompare(b.date));
}

/** Name=value pairs from a response's Set-Cookie headers. */
function cookiesFrom(res: Response): string[] {
  const list = typeof res.headers.getSetCookie === 'function' ? res.headers.getSetCookie() : [];
  return list.map(c => c.split(';')[0].trim()).filter(c => c.includes('='));
}

export const basingstokeDeaneAdapter: BinAdapter = {
  async lookupAddresses(rawPostcode: string): Promise<BinAddress[]> {
    const postcode = normalisePostcode(rawPostcode);

    const first = await safeFetch(PAGE_URL, { tag: TAG });
    if (!first) throw new Error('Basingstoke address lookup: network error');
    if (!first.ok) throw new Error(`Basingstoke address lookup: HTTP ${first.status}`);
    const cookies = cookiesFrom(first);
    const fields = hiddenFields(await first.text());
    if (!fields.__VIEWSTATE) throw new Error('Basingstoke: form state missing from page');

    const form = new URLSearchParams({
      ...fields,
      [`${FINDER}$txtStage1_SearchValue`]: postcode,
      [`${FINDER}$ctl04`]: 'Search',
    });
    const res = await safeFetch(POSTBACK_URL, {
      tag: TAG,
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
        Referer: PAGE_URL,
        ...(cookies.length ? { Cookie: cookies.join('; ') } : {}),
      },
      body: form.toString(),
    });
    if (!res) throw new Error('Basingstoke address lookup: network error');
    if (!res.ok) throw new Error(`Basingstoke address lookup: HTTP ${res.status}`);
    return parseAddressResults(await res.text(), postcode);
  },

  async getCollections(address: BinAddress): Promise<BinCollection[]> {
    const uprn = String(address.uprn).trim();
    if (!/^\d+$/.test(uprn)) throw new Error('Basingstoke: invalid UPRN');
    const res = await safeFetch(PAGE_URL, {
      tag: TAG,
      headers: { Cookie: `${UPRN_COOKIE}=${uprn}` },
    });
    if (!res) throw new Error('Basingstoke schedule: network error');
    if (!res.ok) throw new Error(`Basingstoke schedule: HTTP ${res.status}`);
    return parseSchedule(await res.text());
  },
};

export { GSS_CODE as BASINGSTOKE_DEANE_GSS_CODE };
