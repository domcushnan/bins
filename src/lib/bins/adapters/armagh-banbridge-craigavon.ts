/**
 * Armagh City, Banbridge and Craigavon Borough Council bin day adapter.
 * GSS: N09000002
 *
 * Two GET endpoints, both HTML response:
 *   1. /resident/binday/?postcode={pc}        → <option> dropdown of UPRNs
 *   2. /resident/binday-result/?address={uprn} → bin sections with bg-{colour} headings
 *
 * Bin type and colour come from BOTH the heading text and CSS class
 * (.heading.bg-black, .bg-green, .bg-brown etc.).
 */

import type { BinAddress, BinCollection } from '../types';
import { htmlScrapeAdapter } from '../factories/html-scrape';
import { inferBinType, parseUkDate } from '../parsing';

export const GSS_CODE = 'N09000002';

const BASE_URL = 'https://www.armaghbanbridgecraigavon.gov.uk';

// Council uses coloured-heading CSS classes to categorise bins.
const CSS_CLASS_MAP: Record<string, { bin_type: BinCollection['bin_type']; colour: string }> = {
  black:  { bin_type: 'general',   colour: 'black'  },
  green:  { bin_type: 'recycling', colour: 'green'  },
  brown:  { bin_type: 'garden',    colour: 'brown'  },
  blue:   { bin_type: 'recycling', colour: 'blue'   },
  grey:   { bin_type: 'general',   colour: 'grey'   },
  red:    { bin_type: 'general',   colour: 'red'    },
  yellow: { bin_type: 'recycling', colour: 'yellow' },
};

function parseAddresses(html: string, postcode: string): BinAddress[] {
  const out: BinAddress[] = [];
  const optionRe = /<option\s[^>]*value="([^"]+)"[^>]*>([^<]+)<\/option>/gi;
  let m: RegExpExecArray | null;
  while ((m = optionRe.exec(html)) !== null) {
    const value = m[1].trim();
    const display = m[2]
      .replace(/&amp;/g, '&').replace(/&#39;/g, "'").replace(/&nbsp;/g, ' ').trim();
    if (!value || value === '0' || /select|choose|please/i.test(display)) continue;
    out.push({ uprn: value, display, postcode });
  }
  return out;
}

function parseCollections(html: string): BinCollection[] {
  const out: BinCollection[] = [];

  // Coloured-heading sections: <div class="heading bg-black">Black Bin</div>
  const headingRe = /<[^>]+class="[^"]*heading[^"]*bg-(\w+)[^"]*"[^>]*>([\s\S]*?)<\/(?:div|h[1-6]|p)>/gi;
  let hm: RegExpExecArray | null;
  while ((hm = headingRe.exec(html)) !== null) {
    const cssColour = hm[1].toLowerCase();
    const headingText = hm[2].replace(/<[^>]+>/g, '').trim();
    const cssDefaults = CSS_CLASS_MAP[cssColour] ?? { bin_type: 'other' as const, colour: 'unknown' };

    // Look ahead 600 chars for a date.
    const ahead = html.slice(hm.index + hm[0].length, hm.index + hm[0].length + 600);
    const dateMatch = ahead.match(/(\d{1,2}[\/\s][A-Za-z]+[\/\s]\d{4}|\d{1,2}\/\d{2}\/\d{4})/);
    if (!dateMatch) continue;
    const iso = parseUkDate(dateMatch[1]);
    if (!iso) continue;

    out.push({
      bin_type: headingText ? inferBinType(headingText) : cssDefaults.bin_type,
      date: iso,
      colour: cssDefaults.colour,
      frequency: 'fortnightly',
    });
  }

  // Fallback: any date + nearby bin-type text
  if (out.length === 0) {
    const dateRe = /(\d{1,2}[\/\s][A-Za-z]+[\/\s]\d{4}|\d{1,2}\/\d{2}\/\d{4})/g;
    let dm: RegExpExecArray | null;
    while ((dm = dateRe.exec(html)) !== null) {
      const iso = parseUkDate(dm[1]);
      if (!iso) continue;
      const start = Math.max(0, dm.index - 300);
      const snippet = html.slice(start, dm.index + 50).replace(/<[^>]+>/g, ' ');
      const lc = snippet.toLowerCase();
      const colour =
        ['black', 'green', 'brown', 'blue', 'grey', 'red', 'yellow'].find(c => lc.includes(c)) ??
        'unknown';
      out.push({ bin_type: inferBinType(snippet), date: iso, colour, frequency: 'fortnightly' });
    }
  }

  return out;
}

export const armaghBanbridgeCraigavonAdapter = htmlScrapeAdapter({
  gss_code: GSS_CODE,
  addressUrl: (postcode) => `${BASE_URL}/resident/binday/?postcode=${encodeURIComponent(postcode)}`,
  parseAddresses,
  collectionUrl: (address) =>
    `${BASE_URL}/resident/binday-result/?address=${encodeURIComponent(address.uprn)}`,
  parseCollections,
  baseHeaders: { 'Referer': `${BASE_URL}/resident/binday/` },
});

export { GSS_CODE as ARMAGH_BANBRIDGE_CRAIGAVON_GSS_CODE };
