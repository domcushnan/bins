/**
 * Darlington Borough Council bin day adapter.
 * GSS: E06000005
 *
 * Hybrid factory setup (pembrokeshire pattern):
 *   1. JSON GET /postaladdress/GetAddressesByPostcode/{pc}?local=true
 *      → { results: [{ id, description }] }   (id = UPRN/address ID)
 *   2. HTML GET /bins-waste-and-recycling/dbc-refuse-and-recycling/?uprn={id}
 *      with header X-Requested-With: XMLHttpRequest (required — without it the
 *      server 301-redirects to the full page).
 *      Returns HTML with .refuse-results blocks containing <h2>{bin type}</h2>
 *      followed by a weekday and date.
 */

import type { BinAddress, BinCollection } from '../types';
import type { BinAdapter } from './base';
import { jsonApiAdapter } from '../factories/json-api';
import { htmlScrapeAdapter } from '../factories/html-scrape';
import { load } from 'cheerio';
import { parseUkDate, dedupeCollections } from '../parsing';

const GSS_CODE = 'E06000005';

const BASE_URL = 'https://www.darlington.gov.uk';
const ADDRESS_URL = `${BASE_URL}/postaladdress/GetAddressesByPostcode`;
const COLLECTION_URL = `${BASE_URL}/bins-waste-and-recycling/dbc-refuse-and-recycling/`;
const REFERER = `${BASE_URL}/bins-waste-and-recycling/collection-day-lookup/`;

interface DarlingtonAddressResult { id: string; description: string }
interface DarlingtonAddressResponse { results?: DarlingtonAddressResult[] }

const addressLookup = jsonApiAdapter({
  gss_code: GSS_CODE,
  addressUrl: (postcode) =>
    `${ADDRESS_URL}/${encodeURIComponent(postcode.replace(/\s+/g, ''))}?local=true`,
  parseAddresses: (json, postcode): BinAddress[] => {
    const data = json as DarlingtonAddressResponse;
    if (!Array.isArray(data.results)) return [];
    return data.results
      .map(r => ({ uprn: String(r.id), display: r.description.trim(), postcode }))
      .filter(a => a.uprn && a.display);
  },
  collectionUrl: () => '', // unused — htmlScrape provides getCollections
  parseCollections: () => [],
  requestInit: { headers: { 'Accept': 'application/json, */*', 'Referer': REFERER } },
});

export function parseCollectionHtml(html: string): BinCollection[] {
  const $ = load(html);
  const out: BinCollection[] = [];
  const today = new Date().toISOString().slice(0, 10);
  // The two headings describe groups of streams sharing one date.
  const sections = $('h2.nextCollectionLabel').toArray();
  for (const heading of sections) {
    const group = $(heading).nextUntil('h2.nextCollectionLabel');
    const text = group.text().replace(/\s+/g, ' ');
    const label = group.filter('h2').first().text().trim() || group.find('h2').first().text().trim();
    const date = parseUkDate(text.match(/\d{1,2}(?:st|nd|rd|th)? [A-Za-z]+ \d{4}/)?.[0] ?? '');
    if (!date || date < today) continue;
    const streams: [RegExp, BinCollection['bin_type']][] = [
      [/food/i,'food'], [/recycling/i,'recycling'], [/refuse|rubbish/i,'general'], [/garden/i,'garden'],
    ];
    for (const [re, bin_type] of streams) {
      if (re.test(label)) out.push({ bin_type, date, colour: 'unknown', frequency: 'unknown', notes: label });
    }
  }
  return dedupeCollections(out);
}

const collectionLookup = htmlScrapeAdapter({
  gss_code: GSS_CODE,
  addressUrl: () => '', // unused — jsonApi provides lookupAddresses
  parseAddresses: () => [],
  collectionUrl: (address) =>
    `${COLLECTION_URL}?uprn=${encodeURIComponent(address.uprn)}`,
  collectionRequestInit: () => ({
    headers: {
      'Accept': 'text/html, */*; q=0.01',
      'X-Requested-With': 'XMLHttpRequest',
      'Referer': REFERER,
    },
    redirect: 'follow',
  }),
  parseCollections: parseCollectionHtml,
  dedupe: false, // parseCollectionHtml already dedupes
});

export const darlingtonAdapter: BinAdapter = {
  lookupAddresses: addressLookup.lookupAddresses,
  getCollections: collectionLookup.getCollections,
};

export { GSS_CODE as DARLINGTON_GSS_CODE };
