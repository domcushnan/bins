/**
 * Royal Borough of Kingston upon Thames bin day adapter.
 * GSS: E09000021
 *
 * SocietyWorks WasteWorks platform (same shape as Sutton/Merton).
 * See _societyworks.ts for the shared iCalendar parser.
 */

import type { BinAddress } from '../types';
import { htmlScrapeAdapter } from '../factories/html-scrape';
import { dedupeCollections } from '../parsing';
import { parseIcsCollections } from './_societyworks';

const GSS_CODE = 'E09000021';
const BASE_URL = 'https://waste-services.kingston.gov.uk';

function parseAddresses(html: string, postcode: string): BinAddress[] {
  const selectMatch = html.match(/<select[^>]*id="address"[^>]*>([\s\S]*?)<\/select>/i);
  if (!selectMatch) return [];

  const out: BinAddress[] = [];
  const optionRe = /<option\s+value="(\d+)"[^>]*>([^<]+)<\/option>/gi;
  let m: RegExpExecArray | null;
  while ((m = optionRe.exec(selectMatch[1])) !== null) {
    if (!m[1] || m[1] === '0') continue;
    out.push({ uprn: m[1], display: m[2].replace(/&amp;/g, '&').trim(), postcode });
  }
  return out;
}

export const kingstonAdapter = htmlScrapeAdapter({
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

export { GSS_CODE as KINGSTON_GSS_CODE };
