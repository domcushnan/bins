/**
 * London Borough of Bromley bin day adapter.
 * GSS: E09000006
 *
 * SocietyWorks WasteWorks platform — identical shape to Bexley:
 *   1. POST /waste with postcode={pc} → HTML <option> dropdown
 *   2. GET /waste/{uprn}?page_loading=1 → HTML; retry-while loading via factory.
 */

import type { BinAddress } from '../types';
import { htmlScrapeAdapter } from '../factories/html-scrape';
import { wasteWorksNext } from './_wasteworks-next';

const GSS_CODE = 'E09000006';
const BASE_URL = 'https://recyclingservices.bromley.gov.uk/waste';

function parseAddresses(html: string, postcode: string): BinAddress[] {
  const out: BinAddress[] = [];
  const re = /<option\s+value="(\d+)"[^>]*>([^<]+)<\/option>/gi;
  let m: RegExpExecArray | null;
  while ((m = re.exec(html)) !== null) {
    const display = m[2].trim().replace(/\s+/g, ' ');
    if (m[1] && display) out.push({ uprn: m[1], display, postcode });
  }
  return out;
}

export const bromleyAdapter = htmlScrapeAdapter({
  gss_code: GSS_CODE,
  addressUrl: () => BASE_URL,
  addressRequestInit: (postcode) => ({
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: `postcode=${encodeURIComponent(postcode)}`,
  }),
  parseAddresses,
  collectionUrl: (address) => `${BASE_URL}/${encodeURIComponent(address.uprn)}?page_loading=1`,
  collectionRequestInit: () => ({ headers: { 'x-requested-with': 'fetch' } }),
  parseCollections: html => wasteWorksNext(html),
  baseHeaders: {
    'Origin': 'https://recyclingservices.bromley.gov.uk',
    'Referer': 'https://recyclingservices.bromley.gov.uk/',
  },
  collectionRetry: {
    whileMatches: /Loading your bin days|loading-indicator|Loading\.\.\./i,
    attempts: 5,
    delayMs: 3000,
  },
  dedupe: false,
});

export { GSS_CODE as BROMLEY_GSS_CODE };
