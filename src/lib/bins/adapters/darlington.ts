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
 *      and <h3 class="bold">{date}</h3>.
 */

import type { BinAddress, BinCollection } from '../types';
import type { BinAdapter } from './base';
import { jsonApiAdapter } from '../factories/json-api';
import { htmlScrapeAdapter } from '../factories/html-scrape';
import { inferBinType, inferColour, parseUkDate, dedupeCollections } from '../parsing';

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

function parseCollectionHtml(html: string): BinCollection[] {
  const out: BinCollection[] = [];
  const today = new Date().toISOString().slice(0, 10);

  const blockRe = /<div[^>]+refuse-results[^>]*>([\s\S]*?)(?=<div[^>]+refuse-results|$)/gi;
  let bm: RegExpExecArray | null;
  while ((bm = blockRe.exec(html)) !== null) {
    const chunk = bm[1];

    // First plain <h2> (skip "Your next..." / "followed by..." labels)
    const h2re = /<h2[^>]*>([^<]+)<\/h2>/gi;
    let rawType: string | null = null;
    let h2m: RegExpExecArray | null;
    while ((h2m = h2re.exec(chunk)) !== null) {
      const t = h2m[1].trim();
      if (!/your next|followed by/i.test(t)) { rawType = t; break; }
    }
    if (!rawType) continue;

    const h3m = chunk.match(/<h3[^>]*class="bold"[^>]*>([^<]+)<\/h3>/i);
    if (!h3m) continue;
    const iso = parseUkDate(h3m[1].trim());
    if (!iso || iso < today) continue;

    const bin_type = inferBinType(rawType);
    out.push({
      bin_type,
      date: iso,
      colour: inferColour(rawType),
      frequency: bin_type === 'food' ? 'weekly' : 'fortnightly',
      notes: rawType,
    });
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
