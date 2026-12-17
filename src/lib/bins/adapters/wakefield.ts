/**
 * Wakefield Metropolitan District Council bin day adapter.
 * GSS: E08000036
 *
 * Server-rendered HTML on wakefield.gov.uk:
 *   1. /pick-your-address?where-i-live={pc}
 *      → <a href="/where-i-live?uprn=X&a=Y&usrn=…&p=Z"> address links
 *   2. /where-i-live?uprn=X&a=Y&p=Z
 *      → <strong>Heading</strong> blocks + <div class="colldates"><ul><li>date</li>
 */

import type { BinAddress, BinCollection } from '../types';
import { htmlScrapeAdapter } from '../factories/html-scrape';
import { parseUkDate, dedupeCollections } from '../parsing';

export const GSS_CODE = 'E08000036';

const BASE_URL = 'https://www.wakefield.gov.uk';

const BIN_TYPE_PATTERNS: ReadonlyArray<readonly [RegExp, BinCollection['bin_type']]> = [
  [/food/i, 'food'],
  [/garden/i, 'garden'],
  [/glass/i, 'glass'],
  [/clinical|medical/i, 'clinical'],
  [/recycl|mixed\s+recycl/i, 'recycling'],
  [/household|general|refuse|black|grey/i, 'general'],
];

function inferBinType(heading: string): BinCollection['bin_type'] {
  for (const [re, t] of BIN_TYPE_PATTERNS) if (re.test(heading)) return t;
  return 'other';
}

function colourFor(bin_type: BinCollection['bin_type']): string {
  switch (bin_type) {
    case 'general': return 'black';
    case 'recycling': return 'blue';
    case 'garden': return 'brown';
    case 'food': return 'green';
    case 'glass': return 'purple';
    default: return 'unknown';
  }
}

export function parseAddresses(html: string, postcode: string): BinAddress[] {
  const out: BinAddress[] = [];
  // Links used to be absolute; the site now emits relative hrefs
  // ("/where-i-live?uprn=…&a=…&usrn=…&e=…&n=…&p=…"). Accept both.
  const linkRe = /href="(?:https?:\/\/www\.wakefield\.gov\.uk)?\/where-i-live\?([^"]+)"/gi;
  let m: RegExpExecArray | null;
  while ((m = linkRe.exec(html)) !== null) {
    const params = new URLSearchParams(m[1].replace(/&amp;/g, '&'));
    const uprn = params.get('uprn');
    const display = params.get('a');
    if (uprn && display) out.push({ uprn, display: display.trim(), postcode });
  }
  return out;
}

export function parseCollections(html: string): BinCollection[] {
  const out: BinCollection[] = [];
  const sectionRe = /<div[^>]*class="u-mb-4"[^>]*>\s*<strong>([^<]+)<\/strong>\s*<\/div>([\s\S]*?)(?=<div[^>]*class="u-mb-4"|<\/div>\s*<\/div>\s*<\/div>\s*<div[^>]*class="u-mb-4"|$)/gi;
  let sm: RegExpExecArray | null;

  while ((sm = sectionRe.exec(html)) !== null) {
    const heading = sm[1].trim();
    const body = sm[2];

    const bin_type = inferBinType(heading);
    if (bin_type === 'other' && !/waste|recycl|bin|collection/i.test(heading)) continue;

    const coldatesMatch = body.match(/<div[^>]*class="colldates"[^>]*>([\s\S]*?)<\/div>/i);
    const listHtml = coldatesMatch ? coldatesMatch[1] : body;
    // Each section carries an icon like /images/icons/green-bin-icon.jpg —
    // the most reliable colour signal (household waste is a green bin here).
    const iconColour = body.match(/\/([a-z]+)-bin-icon\./i)?.[1]?.toLowerCase();
    const colour = iconColour ?? colourFor(bin_type);

    const liRe = /<li[^>]*>([\s\S]*?)<\/li>/gi;
    let lm: RegExpExecArray | null;
    while ((lm = liRe.exec(listHtml)) !== null) {
      const dateText = lm[1].replace(/<[^>]+>/g, '').trim();
      const iso = parseUkDate(dateText);
      if (iso) out.push({ bin_type, date: iso, colour, frequency: 'fortnightly', notes: heading });
    }
  }

  return dedupeCollections(out);
}

export const wakefieldAdapter = htmlScrapeAdapter({
  gss_code: GSS_CODE,
  addressUrl: (postcode) => `${BASE_URL}/pick-your-address?where-i-live=${encodeURIComponent(postcode)}`,
  parseAddresses,
  collectionUrl: (address) => {
    const params = new URLSearchParams({ uprn: address.uprn, a: address.display, p: address.postcode });
    return `${BASE_URL}/where-i-live?${params.toString()}`;
  },
  parseCollections,
  baseHeaders: { 'Referer': `${BASE_URL}/` },
});

export { GSS_CODE as WAKEFIELD_GSS_CODE };
