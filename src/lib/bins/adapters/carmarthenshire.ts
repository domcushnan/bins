/**
 * Carmarthenshire County Council (Sir Gaerfyrddin) bin day adapter.
 * GSS: W06000010
 *
 * Hybrid pembrokeshire-pattern adapter on carmarthenshire.gov.wales:
 *   1. GET /Umbraco/Api/ApiNewAddress/Get?postcode={pc}&lang=en-GB
 *      → JSON [{ text, value: UPRN, easiting, northing }]
 *   2. GET /umbraco/Surface/SurfaceRecycling/Index/?uprn={uprn}&lang=en-GB
 *      → HTML with <div class="bin-day-container {Blue|Black|Garden|Nappy}">
 *        sub-divs containing dates in "Tuesday  12/05/2026" format.
 */

import type { BinAddress, BinCollection } from '../types';
import type { BinAdapter } from './base';
import { jsonApiAdapter } from '../factories/json-api';
import { htmlScrapeAdapter } from '../factories/html-scrape';
import { parseUkDate, dedupeCollections } from '../parsing';

const GSS_CODE = 'W06000010';

const BASE_URL = 'https://www.carmarthenshire.gov.wales';
const ADDRESS_API = `${BASE_URL}/Umbraco/Api/ApiNewAddress/Get`;
const COLLECTION_API = `${BASE_URL}/umbraco/Surface/SurfaceRecycling/Index/`;
const REFERER = `${BASE_URL}/council-services/recycling-bins-and-litter/recycling-bin-collections/`;
const LANG = 'en-GB';

interface CarmAddressEntry { text: string; value: string }

// Council-specific CSS class → bin-type mapping.
const CONTAINER_CLASS_MAP: Array<{
  re: RegExp;
  bin_type: BinCollection['bin_type'];
  colour: string;
  frequency: BinCollection['frequency'];
  notes: string;
}> = [
  { re: /Blue/i,   bin_type: 'recycling', colour: 'blue',   frequency: 'weekly',      notes: 'Blue bag recycling and food waste bin' },
  { re: /Black/i,  bin_type: 'general',   colour: 'black',  frequency: 'fortnightly', notes: 'Black bag general waste and glass box' },
  { re: /Garden/i, bin_type: 'garden',    colour: 'brown',  frequency: 'fortnightly', notes: 'Garden waste (paid subscription service)' },
  { re: /Nappy/i,  bin_type: 'other',     colour: 'purple', frequency: 'fortnightly', notes: 'Hygiene / nappy waste (application required)' },
];

const addressLookup = jsonApiAdapter({
  gss_code: GSS_CODE,
  addressUrl: (postcode) => {
    const url = new URL(ADDRESS_API);
    url.searchParams.set('postcode', postcode);
    url.searchParams.set('lang', LANG);
    return url.toString();
  },
  parseAddresses: (json, postcode): BinAddress[] => {
    if (!Array.isArray(json)) return [];
    return (json as CarmAddressEntry[]).map(e => ({
      uprn: e.value,
      display: e.text,
      postcode,
    }));
  },
  collectionUrl: () => '',
  parseCollections: () => [],
  requestInit: { headers: { 'Accept': 'application/json, text/html, */*', 'Referer': REFERER } },
});

function parseCollectionHtml(html: string): BinCollection[] {
  const out: BinCollection[] = [];
  const CONTAINER_RE = /<div[^>]+class="[^"]*bin-day-container\s+([^"]+)"[^>]*>([\s\S]*?)<\/div>/gi;
  let m: RegExpExecArray | null;
  while ((m = CONTAINER_RE.exec(html)) !== null) {
    const config = CONTAINER_CLASS_MAP.find(c => c.re.test(m![1].trim()));
    if (!config) continue;
    const dateMatch = m[2].match(/(\d{1,2}\/\d{1,2}\/\d{4})/);
    if (!dateMatch) continue;
    const iso = parseUkDate(dateMatch[1]);
    if (!iso) continue;
    out.push({
      bin_type: config.bin_type,
      date: iso,
      colour: config.colour,
      frequency: config.frequency,
      notes: config.notes,
    });
  }
  return dedupeCollections(out);
}

const collectionLookup = htmlScrapeAdapter({
  gss_code: GSS_CODE,
  addressUrl: () => '',
  parseAddresses: () => [],
  collectionUrl: (address) => {
    const url = new URL(COLLECTION_API);
    url.searchParams.set('uprn', address.uprn);
    url.searchParams.set('lang', LANG);
    return url.toString();
  },
  parseCollections: parseCollectionHtml,
  baseHeaders: {
    'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
    'Referer': REFERER,
  },
  dedupe: false,
});

export const carmarthenshireAdapter: BinAdapter = {
  lookupAddresses: addressLookup.lookupAddresses,
  getCollections: collectionLookup.getCollections,
};

export { GSS_CODE as CARMARTHENSHIRE_GSS_CODE };
