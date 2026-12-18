/**
 * London Borough of Brent bin day adapter.
 * GSS: E09000005
 *
 * SocietyWorks WasteWorks variant on recyclingservices.brent.gov.uk:
 *   1. POST /waste with postcode={pc} → HTML <option> dropdown
 *   2. GET /waste/{id} → HTML; population is async, returns
 *      "Loading your bin days…" on first hits. Retry-while via factory.
 *
 * Brent's collection HTML differs from Bexley/Bromley — uses
 *   h3.waste-service-name + dl.govuk-summary-list with "Next collection"
 *   "Monday, 12 May" entries (no year in the date string).
 */

import type { BinAddress } from '../types';
import { htmlScrapeAdapter } from '../factories/html-scrape';
import { wasteWorksNext } from './_wasteworks-next';

export const BRENT_GSS_CODE = 'E09000005';
const BASE_URL = 'https://recyclingservices.brent.gov.uk/waste';

function parseAddresses(html: string, postcode: string): BinAddress[] {
  const out: BinAddress[] = [];
  const re = /<option\s+value="(\d+)"\s*>([^<]+)<\/option>/gi;
  let m: RegExpExecArray | null;
  while ((m = re.exec(html)) !== null) {
    const display = m[2].trim();
    if (m[1] && display) out.push({ uprn: m[1], display, postcode });
  }
  return out;
}

export const brentAdapter = htmlScrapeAdapter({
  gss_code: BRENT_GSS_CODE,
  addressUrl: () => BASE_URL,
  addressRequestInit: (postcode) => ({
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ postcode }).toString(),
  }),
  parseAddresses,
  collectionUrl: (address) => `${BASE_URL}/${encodeURIComponent(address.uprn)}`,
  parseCollections: html => wasteWorksNext(html),
  baseHeaders: { 'Referer': BASE_URL },
  collectionRetry: {
    whileMatches: 'Loading your bin days',
    attempts: 10,
    delayMs: 2000,
  },
  dedupe: false,
});
