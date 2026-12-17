/**
 * London Borough of Barnet bin day adapter.
 * GSS: E09000003
 *
 * Bartec-backed widget at myforms.barnet.gov.uk. Two GETs to the same URL:
 *   1. ?postcode=N12+9AB           — returns <select> with Bartec property IDs
 *   2. ?address={id}&submit=Find   — returns bin-collection list HTML
 *
 * Barnet uses an internal Bartec property ID (not the real UPRN). We store
 * that ID in BinAddress.uprn and round-trip it.
 */

import type { BinAdapter } from './base';
import type { BinAddress, BinCollection } from '../types';
import { htmlScrapeAdapter } from '../factories/html-scrape';
import { inferBinType, inferColour, parseUkDate, dedupeCollections } from '../parsing';

export const GSS_CODE = 'E09000003';

const BASE_URL = 'https://myforms.barnet.gov.uk/homepage/11/find-your-bin-collection-day';

function parseAddresses(html: string, postcode: string): BinAddress[] {
  const out: BinAddress[] = [];
  const optRe = /<option\s[^>]*value="(\d+)"[^>]*>\s*([\s\S]*?)\s*<\/option>/gi;
  let m: RegExpExecArray | null;
  while ((m = optRe.exec(html)) !== null) {
    const bartecId = m[1];
    const display = m[2].replace(/\s+/g, ' ').trim();
    if (bartecId && display) out.push({ uprn: bartecId, display, postcode });
  }
  return out;
}

function parseCollections(html: string): BinCollection[] {
  const out: BinCollection[] = [];
  const listStart = html.indexOf('class="list bin-collections"');
  if (listStart === -1) return [];

  const listEnd = html.indexOf('</ul>', listStart);
  const listHtml = listEnd !== -1 ? html.slice(listStart, listEnd) : html.slice(listStart);

  const liRe =
    /<li[^>]*class="[^"]*bin-collection[^"]*"[^>]*>([\s\S]*?)(?=<li[^>]*class="[^"]*bin-collection[^"]*"[^>]*>|$)/gi;
  let li: RegExpExecArray | null;
  while ((li = liRe.exec(listHtml)) !== null) {
    const block = li[1];
    const headingMatch = block.match(/<h4[^>]*class="bin-collection__heading"[^>]*>([\s\S]*?)<\/h4>/i);
    if (!headingMatch) continue;
    const heading = headingMatch[1].replace(/<[^>]+>/g, '').trim();

    const dateMatch = block.match(/<p[^>]*class="bin-collection__date"[^>]*>([\s\S]*?)<\/p>/i);
    if (!dateMatch) continue;
    const dateRaw = dateMatch[1].replace(/<[^>]+>/g, '').trim();
    const iso = parseUkDate(dateRaw);
    if (!iso) continue;

    const bin_type = inferBinType(heading);
    const colour = inferColour(heading);
    const frequency: BinCollection['frequency'] = /food/i.test(heading)
      ? 'weekly'
      : /general|refuse|rubbish|recycl|garden/i.test(heading)
      ? 'fortnightly'
      : 'unknown';

    out.push({ bin_type, date: iso, colour, frequency });
  }
  return dedupeCollections(out);
}

export const barnetAdapter: BinAdapter = htmlScrapeAdapter({
  gss_code: GSS_CODE,
  addressUrl: (postcode) => {
    const url = new URL(BASE_URL);
    url.searchParams.set('postcode', postcode);
    return url;
  },
  parseAddresses,
  collectionUrl: (address) => {
    const url = new URL(BASE_URL);
    url.searchParams.set('address', address.uprn); // Bartec property ID
    url.searchParams.set('submit', 'Find');
    return url;
  },
  parseCollections,
  baseHeaders: {
    Accept: 'text/html,application/xhtml+xml',
    Referer: BASE_URL,
  },
  dedupe: false, // parser already dedupes
});

export { GSS_CODE as BARNET_GSS_CODE };
