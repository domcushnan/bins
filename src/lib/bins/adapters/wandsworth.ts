/**
 * London Borough of Wandsworth bin day adapter.
 * GSS: E09000032
 *
 * Same URL, different query params:
 *   1. GET /my-property/?postcode={pc}  → <select id="UPRN"> dropdown
 *   2. GET /my-property/?UPRN={uprn}    → collection cards with
 *      h4.collection-heading + "Next: <date>" / "Previous: <date>"
 *
 * Frequency inferred from the gap between Previous and Next dates
 * (≤8d → weekly, ≤16d → fortnightly, ≤35d → monthly).
 */

import type { BinAddress, BinCollection } from '../types';
import { htmlScrapeAdapter } from '../factories/html-scrape';
import { inferBinType, inferColour, parseUkDate } from '../parsing';

export const GSS_CODE = 'E09000032';

const BASE_URL = 'https://www.wandsworth.gov.uk';

function parseAddresses(html: string, postcode: string): BinAddress[] {
  const selectMatch = html.match(/<select[^>]*id="UPRN"[^>]*>([\s\S]*?)<\/select>/i);
  if (!selectMatch) return [];

  const out: BinAddress[] = [];
  const optRe = /<option\s+value="([^"]+)"[^>]*>([^<]+)<\/option>/gi;
  let m: RegExpExecArray | null;
  while ((m = optRe.exec(selectMatch[1])) !== null) {
    const uprn = m[1].trim();
    const display = m[2].trim().replace(/\s+/g, ' ');
    if (uprn && display) out.push({ uprn, display, postcode });
  }
  return out;
}

function parseCollections(html: string): BinCollection[] {
  // Find the rubbish & recycling card; anchor on the .collection style block.
  const styleIdx = html.indexOf('.collection {');
  if (styleIdx === -1) return [];
  const cardStart = html.indexOf('<div class="card">', styleIdx);
  if (cardStart === -1) return [];
  const cardEnd = html.indexOf('</div>', html.indexOf('</div>', cardStart) + 6);
  const card = html.slice(cardStart, cardEnd + 6000);

  if (/could not find a collection day/i.test(card)) return [];

  const out: BinCollection[] = [];
  const headingRe = /<h4[^>]*class="collection-heading"[^>]*>([^<]+)<\/h4>([\s\S]*?)(?=<h4|<\/div>\s*<\/div>\s*<\/div>|<p[^>]*class="text-right")/gi;
  let hm: RegExpExecArray | null;
  while ((hm = headingRe.exec(card)) !== null) {
    const service = hm[1].trim();
    const section = hm[2];

    const nextMatch = section.match(/<strong>Next:<\/strong>\s*([^<]+)/i);
    if (!nextMatch) continue;
    const iso = parseUkDate(nextMatch[1].trim());
    if (!iso) continue;

    let frequency: BinCollection['frequency'] = 'weekly';
    const prevMatch = section.match(/<strong>Previous:<\/strong>\s*([^<]+)/i);
    if (prevMatch) {
      const prevIso = parseUkDate(prevMatch[1].trim());
      if (prevIso) {
        const daysDiff = Math.round(
          (new Date(iso).getTime() - new Date(prevIso).getTime()) / 86400000,
        );
        frequency =
          daysDiff <= 8 ? 'weekly' :
          daysDiff <= 16 ? 'fortnightly' :
          daysDiff <= 35 ? 'monthly' : 'unknown';
      }
    }

    const bin_type = inferBinType(service);
    // Skip non-bin services unless they're flagged "small electrical items" etc.
    if (bin_type === 'other' && !/electric|small/i.test(service)) {
      out.push({ bin_type: 'other', date: iso, colour: 'unknown', frequency });
    } else if (bin_type !== 'other') {
      out.push({ bin_type, date: iso, colour: inferColour(service), frequency });
    }
  }

  return out;
}

export const wandsworthAdapter = htmlScrapeAdapter({
  gss_code: GSS_CODE,
  addressUrl: (postcode) => `${BASE_URL}/my-property/?postcode=${encodeURIComponent(postcode)}`,
  parseAddresses,
  collectionUrl: (address) => `${BASE_URL}/my-property/?UPRN=${encodeURIComponent(address.uprn)}`,
  parseCollections,
});

export { GSS_CODE as WANDSWORTH_GSS_CODE };
