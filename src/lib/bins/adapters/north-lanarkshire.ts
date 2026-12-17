/**
 * North Lanarkshire Council bin adapter.
 * GSS: S12000044
 *
 *   Address: Drupal AJAX 4-step flow on /bin-collection-dates — too
 *            stateful to fit a single factory call (each AJAX hop returns
 *            Drupal command objects with a refreshed form_build_id;
 *            steps must run in order with cookies). Hand-rolled.
 *   Collection: GET /bin-collection-calendar/{routeId}/{uprn} → HTML
 *               with per-month tables tagged via CSS class on each <td>.
 *               htmlScrapeAdapter handles the single-fetch lookup +
 *               class-to-bin mapping.
 */

import type { BinAdapter } from './base';
import type { BinAddress, BinCollection } from '../types';
import { htmlScrapeAdapter } from '../factories/html-scrape';

const BASE_URL = 'https://www.northlanarkshire.gov.uk';
const BROWSER_UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36';
const NAME = 'NorthLanarkshireAdapter';

export const NORTH_LANARKSHIRE_GSS_CODE = 'S12000044';

interface BinEvent {
  bin_type: BinCollection['bin_type'];
  colour: string;
  label: string;
}

const CLASS_TO_BINS: Record<string, BinEvent[]> = {
  'food-and-garden--glass-metals-plastics-and-cartons': [
    { bin_type: 'food', colour: 'green', label: 'Food and Garden Waste' },
    { bin_type: 'glass', colour: 'grey', label: 'Glass, Metals, Plastics and Cartons' },
  ],
  'blue-lidded-recycling-bin': [
    { bin_type: 'recycling', colour: 'blue', label: 'Blue Lidded Recycling Bin' },
  ],
  'blue-lidded-recycling-bin--food-and-garden': [
    { bin_type: 'recycling', colour: 'blue', label: 'Blue Lidded Recycling Bin' },
    { bin_type: 'food', colour: 'green', label: 'Food and Garden Waste' },
  ],
  'general-waste': [
    { bin_type: 'general', colour: 'grey', label: 'General Waste' },
  ],
  'general-waste--food-and-garden': [
    { bin_type: 'general', colour: 'grey', label: 'General Waste' },
    { bin_type: 'food', colour: 'green', label: 'Food and Garden Waste' },
  ],
  'glass-metals-plastics-and-cartons': [
    { bin_type: 'glass', colour: 'grey', label: 'Glass, Metals, Plastics and Cartons' },
  ],
};

const MONTH_MAP: Record<string, number> = {
  January: 1, February: 2, March: 3, April: 4, May: 5, June: 6,
  July: 7, August: 8, September: 9, October: 10, November: 11, December: 12,
};

const collectionImpl = htmlScrapeAdapter({
  gss_code: NORTH_LANARKSHIRE_GSS_CODE,

  addressUrl: () => BASE_URL,
  parseAddresses: () => [],

  collectionUrl: (address) => {
    const rawUprn = address.uprn;
    let routeId = rawUprn;
    let uprn = rawUprn;
    if (rawUprn.includes(':')) [routeId, uprn] = rawUprn.split(':');
    return `${BASE_URL}/bin-collection-calendar/${routeId}/${uprn}`;
  },
  collectionRequestInit: () => ({
    headers: { 'User-Agent': BROWSER_UA, 'Accept': 'text/html', 'Referer': BASE_URL },
  }),
  parseCollections: (html): BinCollection[] => {
    const out: BinCollection[] = [];
    const today = new Date();
    const cutoff = new Date(today);
    cutoff.setMonth(cutoff.getMonth() + 6);

    const tableRe = /<table>([\s\S]*?)<\/table>/gi;
    let tableMatch: RegExpExecArray | null;

    while ((tableMatch = tableRe.exec(html)) !== null) {
      const captionMatch = tableMatch[1].match(
        /<caption>([A-Za-z]+)\s+(\d{4})<\/caption>/i,
      );
      if (!captionMatch) continue;
      const monthNum = MONTH_MAP[captionMatch[1]];
      const year = parseInt(captionMatch[2], 10);
      if (!monthNum || !year) continue;

      const tdRe = /<td(?:\s+class="([^"]*)")?>([\s\S]*?)<\/td>/gi;
      let tdMatch: RegExpExecArray | null;
      while ((tdMatch = tdRe.exec(tableMatch[1])) !== null) {
        const cssClass = (tdMatch[1] ?? '').trim();
        const content = tdMatch[2].replace(/<[^>]+>/g, '').trim();
        if (!content || !/^\d+$/.test(content) || !cssClass) continue;

        const day = parseInt(content, 10);
        const dateStr = `${year}-${String(monthNum).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
        const date = new Date(dateStr);
        if (date < today || date > cutoff) continue;

        const bins = CLASS_TO_BINS[cssClass];
        if (!bins) continue;
        for (const bin of bins) {
          out.push({
            bin_type: bin.bin_type,
            date: dateStr,
            colour: bin.colour,
            frequency: 'fortnightly',
            notes: bin.label,
          });
        }
      }
    }

    const seen = new Set<string>();
    return out.filter(c => {
      const key = `${c.date}:${c.bin_type}:${c.colour}`;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
  },

  dedupe: false,
});

interface DrupalCommand { command: string; data?: string; new?: string }

async function postAjax(
  url: string,
  body: Record<string, string>,
  cookie: string,
): Promise<DrupalCommand[]> {
  const res = await fetch(url, {
    method: 'POST',
    headers: {
      'User-Agent': BROWSER_UA,
      'Accept': 'application/json, text/javascript, */*; q=0.01',
      'Content-Type': 'application/x-www-form-urlencoded',
      'X-Requested-With': 'XMLHttpRequest',
      'Cookie': cookie,
      'Referer': `${BASE_URL}/bin-collection-dates`,
    },
    body: new URLSearchParams(body).toString(),
    redirect: 'follow',
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json() as Promise<DrupalCommand[]>;
}

function parseCookieHeader(setCookie: string): string {
  return setCookie.split(',').map(c => c.split(';')[0].trim()).filter(Boolean).join('; ');
}

const AJAX_URL = `${BASE_URL}/bin-collection-dates?element_parents=address_finder&ajax_form=1`;
const FORM_ID = 'ace_bin_collection_dates_address_finder_form';
const ADDR_PREFIX = 'addr:';

interface SearchResult {
  cookie: string;
  formBuildId: string;
  options: Array<{ value: string; label: string }>;
}

/** Parse the address <option>s from the Drupal AJAX insert HTML. */
export function parseAddressOptions(html: string): Array<{ value: string; label: string }> {
  const out: Array<{ value: string; label: string }> = [];
  const optRe = /<option\s+value="([^"]+)"[^>]*>([\s\S]*?)<\/option>/gi;
  let m: RegExpExecArray | null;
  while ((m = optRe.exec(html)) !== null) {
    const value = m[1].replace(/&amp;/g, '&').replace(/&#039;/g, "'").trim();
    const label = m[2].replace(/<[^>]+>/g, '').replace(/&amp;/g, '&').replace(/&#039;/g, "'").trim();
    if (value && label) out.push({ value, label });
  }
  return out;
}

/** Steps 1–2: load the form, then AJAX-search the postcode. */
async function searchPostcode(postcode: string): Promise<SearchResult | null> {
  const pageRes = await fetch(`${BASE_URL}/bin-collection-dates`, {
    headers: { 'User-Agent': BROWSER_UA, 'Accept': 'text/html' },
  });
  const pageHtml = await pageRes.text();
  const cookie = parseCookieHeader(pageRes.headers.get('set-cookie') ?? '');
  const buildIdMatch = pageHtml.match(/name="form_build_id"\s+value="([^"]+)"/);
  if (!buildIdMatch) return null;

  const cmds = await postAjax(AJAX_URL, {
    address_finder_postcode_search_text: postcode,
    address_finder_postcode_search_button: 'Find address',
    _triggering_element_name: 'address_finder_postcode_search_button',
    _triggering_element_value: 'Find address',
    form_build_id: buildIdMatch[1],
    form_id: FORM_ID,
    address_finder_confirm_address_selection: 'Confirm',
  }, cookie);

  const formBuildId = cmds.find(c => c.command === 'update_build_id')?.new ?? buildIdMatch[1];
  const insertHtml = cmds.filter(c => c.command === 'insert').map(c => c.data ?? '').join('\n');
  return { cookie, formBuildId, options: parseAddressOptions(insertHtml) };
}

/**
 * Steps 3–4: confirm an address option and submit, which redirects to
 * /bin-collection-dates/{routeId}/{uprn}. Returns "routeId:uprn".
 */
async function resolveRoute(postcode: string, search: SearchResult, optionValue: string): Promise<string | null> {
  const cmds = await postAjax(AJAX_URL, {
    address_finder_postcode_search_text: postcode,
    'address_finder[address_select][address_options]': optionValue,
    address_finder_confirm_address_selection: 'Confirm',
    _triggering_element_name: 'address_finder_confirm_address_selection',
    _triggering_element_value: 'Confirm',
    form_build_id: search.formBuildId,
    form_id: FORM_ID,
  }, search.cookie);

  const build2 = cmds.find(c => c.command === 'update_build_id')?.new ?? search.formBuildId;
  const insertHtml = cmds.filter(c => c.command === 'insert').map(c => c.data ?? '').join('\n');
  const addrLine2 =
    insertHtml.match(/name="address_finder\[address_line_2\]"\s+value="([^"]+)"/)?.[1] ?? optionValue;

  const finalRes = await fetch(`${BASE_URL}/bin-collection-dates`, {
    method: 'POST',
    headers: {
      'User-Agent': BROWSER_UA,
      'Accept': 'text/html',
      'Content-Type': 'application/x-www-form-urlencoded',
      'Cookie': search.cookie,
      'Referer': `${BASE_URL}/bin-collection-dates`,
    },
    body: new URLSearchParams({
      address_finder_postcode_search_text: postcode,
      'address_finder[address_line_2]': addrLine2,
      address_finder_confirm_address_selection: 'Confirm',
      submit_address_selection: 'Next',
      form_build_id: build2,
      form_id: FORM_ID,
    }).toString(),
    redirect: 'follow',
  });

  const routeMatch = finalRes.url.match(/\/bin-collection-dates\/([^/]+)\/(\d+)/);
  return routeMatch ? `${routeMatch[1]}:${routeMatch[2]}` : null;
}

/**
 * Addresses come back as "addr:{option value}" (the council's option value is
 * the address text, not a UPRN). getCollections resolves the route on demand
 * by replaying the confirm step for that option. Legacy "routeId:uprn" values
 * are still accepted directly.
 */
export const northLanarkshireAdapter: BinAdapter = {
  async lookupAddresses(postcode: string): Promise<BinAddress[]> {
    const clean = postcode.trim().toUpperCase();
    try {
      const search = await searchPostcode(clean);
      if (!search) return [];
      return search.options.map(o => ({ uprn: `${ADDR_PREFIX}${o.value}`, display: o.label, postcode: clean }));
    } catch (err) {
      console.error(`[${NAME}] lookupAddresses error:`, String(err));
      return [];
    }
  },
  async getCollections(address: BinAddress): Promise<BinCollection[]> {
    if (address.uprn.startsWith('pending:')) return [];
    if (!address.uprn.startsWith(ADDR_PREFIX)) return collectionImpl.getCollections(address);
    try {
      const clean = address.postcode.trim().toUpperCase();
      const optionValue = address.uprn.slice(ADDR_PREFIX.length);
      const search = await searchPostcode(clean);
      if (!search) return [];
      const route = await resolveRoute(clean, search, optionValue);
      if (!route) return [];
      return collectionImpl.getCollections({ ...address, uprn: route });
    } catch (err) {
      console.error(`[${NAME}] getCollections error:`, String(err));
      return [];
    }
  },
};
