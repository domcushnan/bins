/**
 * Babergh and Mid Suffolk "Check your collection day" (shared Liferay portal).
 *
 * The page's postcode lookup is a Liferay JSON web service call, and the
 * collection days come back as a server-rendered table:
 *
 *   1. GET  /check-your-collection-day  → session cookies, Liferay auth token,
 *      company id and the form's action URL / formDate
 *   2. POST /api/jsonws/invoke  /placecube_digitalplace.addresscontext/
 *      search-address-by-postcode  → [{ UPRN, fullAddress, ... }]
 *   3. POST the form (a render request) with the chosen UPRN → HTML table of
 *      collection type / next collection date
 *
 * All three are reads; the form submission only renders the result page.
 */
import { assertNotBlocked, normalisePostcode, parseUkDate, redactUrl, safeFetch } from '../parsing';
import { londonToday } from './_devon-address-finder';
import type { BinAddress, BinCollection } from '../types';
import type { BinAdapter } from './base';

const services: Record<string, BinCollection['bin_type']> = {
  'Refuse Collection (General Rubbish)': 'general',
  'Recycling Collection': 'recycling',
  'Food Waste Collection': 'food',
  'Paper And Card Collection': 'recycling',
  'Garden Waste Collection': 'garden',
  'Garden Waste Collection (Brown Bin)': 'garden',
  'Brown Bin Collection': 'garden',
};

// The round column is the ordinary weekday. The date column includes changes.
// Trade collections can appear in the very same table as household waste.
export function suffolkDates(table: string[][], now = new Date()) {
  const today = londonToday(now);
  const rows = new Map<string, BinCollection>();
  for (const [notes, when] of table) {
    if (!Object.hasOwn(services, notes) || !when) continue;
    const date = parseUkDate(when, now);
    if (date && date >= today) rows.set(date + notes, {
      date, notes, bin_type: services[notes], colour: 'unknown', frequency: 'unknown',
    });
  }
  return [...rows.values()].sort((a, b) => a.date.localeCompare(b.date));
}

const decode = (s: string) => s
  .replace(/&nbsp;/gi, ' ').replace(/&amp;/g, '&').replace(/&#39;|&#039;/g, "'")
  .replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>');

/** Table rows as trimmed cell text. */
export function suffolkTable(html: string): string[][] {
  const rows: string[][] = [];
  for (const tr of html.match(/<tr[\s\S]*?<\/tr>/gi) ?? []) {
    const cells = [...tr.matchAll(/<t[dh][^>]*>([\s\S]*?)<\/t[dh]>/gi)]
      .map(m => decode(m[1].replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim());
    if (cells.length) rows.push(cells);
  }
  return rows;
}

const NS = '_com_placecube_digitalplace_local_waste_portlet_CollectionDayFinderPortlet_';

export interface SuffolkForm {
  authToken: string;
  companyId: string;
  action: string;
  formDate: string;
}

/** The tokens and form fields the public page itself uses. */
export function suffolkForm(html: string): SuffolkForm | null {
  const authToken = /Liferay\.authToken\s*=\s*'([^']+)'/.exec(html)?.[1];
  const companyId = /getCompanyId:\s*function\(\)\s*\{\s*return\s*'(\d+)'/.exec(html)?.[1];
  const action = /<form action="([^"]*mvcRenderCommandName=[^"]*get_days)"/.exec(html)?.[1];
  const formDate = new RegExp(NS + 'formDate"[^>]*value="(\\d+)"').exec(html)?.[1] ?? String(Date.now());
  if (!authToken || !companyId || !action) return null;
  return { authToken, companyId, action: decode(action), formDate };
}

export function suffolkAddresses(json: unknown, postcode: string): BinAddress[] {
  if (!Array.isArray(json)) return [];
  const out: BinAddress[] = [];
  for (const row of json as Array<{ UPRN?: unknown; fullAddress?: unknown }>) {
    const uprn = String(row.UPRN ?? '').trim();
    const display = typeof row.fullAddress === 'string' ? row.fullAddress.trim().replace(/\s+/g, ' ') : '';
    if (/^\d{5,12}$/.test(uprn) && display && !out.some(a => a.uprn === uprn)) out.push({ uprn, display, postcode });
  }
  return out;
}

function district(host: string): BinAdapter {
  const origin = 'https://' + host;
  const tag = 'SuffolkJoint:' + host;

  async function search(raw: string) {
    const postcode = normalisePostcode(raw);
    const pageRes = await safeFetch(origin + '/check-your-collection-day', { tag, headers: { Accept: 'text/html' } });
    const pageBody = pageRes ? await pageRes.text() : null;
    assertNotBlocked(pageRes, pageBody, tag);
    if (!pageRes!.ok) throw new Error(`${tag}: HTTP ${pageRes!.status} from collection page`);
    const form = suffolkForm(pageBody!);
    if (!form) throw new Error(`${tag}: collection form not found`);
    const setCookies = typeof pageRes!.headers.getSetCookie === 'function' ? pageRes!.headers.getSetCookie() : [];
    const cookie = setCookies.map(c => c.split(';')[0]).join('; ');

    const cmd = {
      '/placecube_digitalplace.addresscontext/search-address-by-postcode': {
        companyId: form.companyId, postcode, fallbackToNationalLookup: false,
      },
    };
    const res = await safeFetch(origin + '/api/jsonws/invoke', {
      tag,
      method: 'POST',
      headers: {
        Accept: 'application/json',
        'Content-Type': 'application/x-www-form-urlencoded',
        'X-CSRF-Token': form.authToken,
        ...(cookie ? { Cookie: cookie } : {}),
      },
      body: new URLSearchParams({ cmd: JSON.stringify(cmd), p_auth: form.authToken }).toString(),
    });
    const body = res ? await res.text() : null;
    assertNotBlocked(res, body, tag);
    if (!res!.ok) throw new Error(`${tag}: HTTP ${res!.status} from address lookup`);
    let json: unknown;
    try { json = JSON.parse(body!); } catch { throw new Error(`${tag}: address lookup was not JSON`); }
    return { postcode, form, cookie, rows: suffolkAddresses(json, postcode) };
  }

  async function lookupSelection(pc: string, uprn: string) {
    const { postcode, form, cookie, rows } = await search(pc);
    const selected = rows.find(r => r.uprn === uprn);
    if (!selected) return null;
    const res = await safeFetch(form.action, {
      tag,
      method: 'POST',
      headers: {
        Accept: 'text/html',
        'Content-Type': 'application/x-www-form-urlencoded',
        ...(cookie ? { Cookie: cookie } : {}),
      },
      body: new URLSearchParams({
        [NS + 'formDate']: form.formDate,
        [NS + 'postcode']: postcode,
        [NS + 'fullAddress']: selected.display,
        [NS + 'uprn']: selected.uprn,
      }).toString(),
    });
    const body = res ? await res.text() : null;
    assertNotBlocked(res, body, tag);
    if (!res!.ok) throw new Error(`${tag}: HTTP ${res!.status} from ${redactUrl(form.action)}`);
    const collections = suffolkDates(suffolkTable(body!));
    if (!collections.length) console.warn('Suffolk calendar empty', host);
    return { address: selected.display, collections };
  }

  return {
    lookupSelection,
    async lookupAddresses(pc) { return (await search(pc)).rows; },
    async getCollections(a) { return (await lookupSelection(a.postcode, a.uprn))?.collections ?? []; },
  };
}

export const baberghAdapter = district('babergh.gov.uk');
export const midSuffolkAdapter = district('www.midsuffolk.gov.uk');
