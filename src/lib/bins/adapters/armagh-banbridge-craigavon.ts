/**
 * Armagh City, Banbridge and Craigavon Borough Council bin day adapter.
 * GSS: N09000002
 *
 * Two GET endpoints, both HTML response:
 *   1. /resident/binday-address/?postcode={pc} → <option> dropdown of UPRNs
 *      (the old /resident/binday/ path now 301-redirects here, dropping the query)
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

export function parseAddresses(html: string, postcode: string): BinAddress[] {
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

export function parseCollections(html: string): BinCollection[] {
  const out: BinCollection[] = [];

  // Each bin type is a section headed by
  //   <div class="heading bg-black"><h2>… Domestic Collections</h2></div>
  // followed by a list of <h4>Wednesday 23/12/2026</h4> dates until the next
  // heading. Collect every date in each section.
  const headingRe = /<div[^>]*class="[^"]*\bheading\b[^"]*\bbg-(\w+)[^"]*"[^>]*>([\s\S]*?)<\/div>/gi;
  const headings: Array<{ colour: string; text: string; start: number; end: number }> = [];
  let hm: RegExpExecArray | null;
  while ((hm = headingRe.exec(html)) !== null) {
    headings.push({
      colour: hm[1].toLowerCase(),
      text: hm[2].replace(/<[^>]+>/g, ' ').replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim(),
      start: hm.index,
      end: hm.index + hm[0].length,
    });
  }

  headings.forEach((h, i) => {
    const section = html.slice(h.end, i + 1 < headings.length ? headings[i + 1].start : undefined);
    // The heading colour is authoritative ("Domestic Collections" under
    // bg-black, "Garden & Food Collections" under bg-brown); fall back to
    // the heading text only for colours we don't know.
    const known = CSS_CLASS_MAP[h.colour];
    const cssDefaults = known ?? { bin_type: 'other' as const, colour: 'unknown' };
    const bin_type = known ? known.bin_type : inferBinType(h.text);
    const dateRe = /(\d{1,2}\/\d{1,2}\/\d{4}|\d{1,2}\s+[A-Za-z]+\s+\d{4})/g;
    let dm: RegExpExecArray | null;
    while ((dm = dateRe.exec(section)) !== null) {
      const iso = parseUkDate(dm[1]);
      if (!iso) continue;
      out.push({ bin_type, date: iso, colour: cssDefaults.colour, frequency: 'fortnightly' });
    }
  });

  return out;
}

export const armaghBanbridgeCraigavonAdapter = htmlScrapeAdapter({
  gss_code: GSS_CODE,
  addressUrl: (postcode) => `${BASE_URL}/resident/binday-address/?postcode=${encodeURIComponent(postcode)}`,
  parseAddresses,
  collectionUrl: (address) =>
    `${BASE_URL}/resident/binday-result/?address=${encodeURIComponent(address.uprn)}`,
  parseCollections,
  baseHeaders: { 'Referer': `${BASE_URL}/resident/when-is-my-bin-day/` },
});

export { GSS_CODE as ARMAGH_BANBRIDGE_CRAIGAVON_GSS_CODE };
