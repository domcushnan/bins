/**
 * Royal Borough of Windsor and Maidenhead bin day adapter.
 * GSS: E06000040
 *
 * Two plain GETs on rbwm.gov.uk:
 *   1. forms.rbwm.gov.uk/homepage/2/find-your-household-bin-collection-dates?postcode={pc}
 *      → HTML; scrape href "uprn=NNN" + .address-text spans.
 *   2. forms.rbwm.gov.uk/bincollections?uprn={uprn}
 *      → <div class="widget-bin-collections"> with <tr><td>type</td><td>7th May 2026</td></tr>.
 *
 * Council frequency: recycling+food weekly, refuse + garden fortnightly.
 * Combined "Recycling and Food Waste" line is expanded into two collection
 * entries (one recycling, one food) sharing the same date.
 */

import type { BinAddress, BinCollection } from '../types';
import { htmlScrapeAdapter } from '../factories/html-scrape';
import { dedupeCollections } from '../parsing';

const GSS_CODE = 'E06000040';

const COLLECTIONS_URL = 'https://forms.rbwm.gov.uk/bincollections';
const ADDRESS_SEARCH_URL =
  'https://forms.rbwm.gov.uk/homepage/2/find-your-household-bin-collection-dates';

const TYPE_PATTERNS: ReadonlyArray<readonly [RegExp, BinCollection['bin_type']]> = [
  [/food/i, 'food'],
  [/garden/i, 'garden'],
  [/glass/i, 'glass'],
  [/recycl/i, 'recycling'],
  [/refuse|general|rubbish|residual/i, 'general'],
];

function inferBinType(label: string): BinCollection['bin_type'] {
  if (/recycl.*food|food.*recycl/i.test(label)) return 'recycling';
  for (const [re, t] of TYPE_PATTERNS) if (re.test(label)) return t;
  return 'other';
}

const COLOUR_PATTERNS: ReadonlyArray<readonly [RegExp, string]> = [
  [/garden/i, 'green'],
  [/recycl.*food|food.*recycl|recycl/i, 'blue'],
  [/food/i, 'brown'],
  [/refuse|general|rubbish|residual/i, 'black'],
];

function inferColour(label: string): string {
  for (const [re, c] of COLOUR_PATTERNS) if (re.test(label)) return c;
  return 'unknown';
}

const MONTH_MAP: Record<string, string> = {
  january: '01', february: '02', march: '03', april: '04',
  may: '05', june: '06', july: '07', august: '08',
  september: '09', october: '10', november: '11', december: '12',
};

function parseDate(raw: string): string | null {
  const cleaned = raw.replace(/(\d+)(?:st|nd|rd|th)/gi, '$1').trim();
  const m = cleaned.match(/(\d{1,2})\s+([a-z]+)\s+(\d{4})/i);
  if (!m) return null;
  const moNum = MONTH_MAP[m[2].toLowerCase()];
  return moNum ? `${m[3]}-${moNum}-${m[1].padStart(2, '0')}` : null;
}

function parseAddresses(html: string, postcode: string): BinAddress[] {
  const out: BinAddress[] = [];
  const uprnRe = /uprn[=\/](\d{10,12})[^"']*/gi;
  const displayRe = /class="[^"]*address-text[^"]*"[^>]*>([\s\S]*?)<\/[^>]+>/gi;

  const uprnMatches = [...html.matchAll(uprnRe)];
  const displayMatches = [...html.matchAll(displayRe)];

  for (let i = 0; i < uprnMatches.length; i++) {
    const uprn = uprnMatches[i][1];
    const display = displayMatches[i]
      ? displayMatches[i][1].replace(/<[^>]+>/g, '').trim()
      : uprn;
    if (uprn) out.push({ uprn, display, postcode });
  }
  return out;
}

function parseCollections(html: string): BinCollection[] {
  const widgetMatch = html.match(
    /<div[^>]*class="[^"]*widget-bin-collections[^"]*"[^>]*>([\s\S]*?)<\/div>/i,
  );
  const scope = widgetMatch ? widgetMatch[1] : html;

  const out: BinCollection[] = [];
  const trRe = /<tr[^>]*>([\s\S]*?)<\/tr>/gi;
  let tr: RegExpExecArray | null;
  while ((tr = trRe.exec(scope)) !== null) {
    const tds = [...tr[1].matchAll(/<td[^>]*>([\s\S]*?)<\/td>/gi)];
    if (tds.length < 2) continue;

    const typeLabel = tds[0][1].replace(/<[^>]+>/g, '').trim();
    const dateText = tds[1][1].replace(/<[^>]+>/g, '').trim();
    if (!typeLabel || !dateText) continue;

    const iso = parseDate(dateText);
    if (!iso) continue;

    const bin_type = inferBinType(typeLabel);
    const colour = inferColour(typeLabel);
    const frequency: BinCollection['frequency'] =
      (bin_type === 'general' || bin_type === 'garden') ? 'fortnightly' : 'weekly';

    out.push({ bin_type, date: iso, colour, frequency, notes: typeLabel });

    // Combined line → expand into separate food entry too.
    if (/recycl.*food|food.*recycl/i.test(typeLabel)) {
      out.push({
        bin_type: 'food',
        date: iso,
        colour: 'brown',
        frequency: 'weekly',
        notes: typeLabel,
      });
    }
  }
  return dedupeCollections(out);
}

export const windsorMaidenheadAdapter = htmlScrapeAdapter({
  gss_code: GSS_CODE,
  addressUrl: (postcode) => `${ADDRESS_SEARCH_URL}?postcode=${encodeURIComponent(postcode)}`,
  parseAddresses,
  collectionUrl: (address) => `${COLLECTIONS_URL}?uprn=${encodeURIComponent(address.uprn)}`,
  parseCollections,
  dedupe: false, // parseCollections dedupes
});

export { GSS_CODE as WINDSOR_MAIDENHEAD_GSS_CODE };
