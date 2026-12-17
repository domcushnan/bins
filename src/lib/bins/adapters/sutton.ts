/**
 * London Borough of Sutton bin day adapter.
 * GSS: E09000029
 *
 * SocietyWorks WasteWorks platform:
 *   1. POST /waste with postcode=X     → HTML <select id="address"> of property IDs
 *   2. GET /waste/{propertyId}/calendar.ics → iCalendar (parsed as text)
 *
 * Note: BinAddress.uprn holds the WasteWorks property ID, not OS UPRN.
 */

import { htmlScrapeAdapter } from '../factories/html-scrape';
import { dedupeCollections } from '../parsing';
import type { BinAddress } from '../types';
import { parseIcsCollections } from './_societyworks';

const GSS_CODE = 'E09000029';
const BASE_URL = 'https://waste-services.sutton.gov.uk';

function parseAddresses(html: string, postcode: string): BinAddress[] {
  const selectMatch = html.match(/<select[^>]*id="address"[^>]*>([\s\S]*?)<\/select>/i);
  if (!selectMatch) return [];

  const out: BinAddress[] = [];
  const optionRe = /<option\s+value="(\d+)"[^>]*>([^<]+)<\/option>/gi;
  let m: RegExpExecArray | null;
  while ((m = optionRe.exec(selectMatch[1])) !== null) {
    const id = m[1];
    if (!id || id === '0') continue;
    out.push({ uprn: id, display: m[2].replace(/&amp;/g, '&').trim(), postcode });
  }
  return out;
}

export const suttonAdapter = htmlScrapeAdapter({
  gss_code: GSS_CODE,
  addressUrl: () => `${BASE_URL}/waste`,
  addressRequestInit: (postcode) => ({
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: `postcode=${encodeURIComponent(postcode)}`,
  }),
  parseAddresses,
  collectionUrl: (address) => `${BASE_URL}/waste/${encodeURIComponent(address.uprn)}/calendar.ics`,
  collectionRequestInit: () => ({ headers: { 'Accept': 'text/calendar,*/*' } }),
  parseCollections: (ics) => dedupeCollections(parseIcsCollections(ics)),
  baseHeaders: { 'Origin': BASE_URL, 'Referer': `${BASE_URL}/waste` },
});

export { GSS_CODE as SUTTON_GSS_CODE };
