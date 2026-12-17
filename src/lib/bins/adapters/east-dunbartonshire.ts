/**
 * East Dunbartonshire Council bin day adapter.
 * GSS: S12000045
 *
 * Single URL with query params on www.eastdunbarton.gov.uk:
 *   Address:    ?uprnSearch=true&address={pc}
 *               → HTML links <a href="?uprn={uprn}…"><strong>street</strong>
 *                 <span>postcode</span>
 *   Collection: ?uprn={uprn}
 *               → HTML with CSS-class-tagged bin sections
 *                 (food-caddy / plastic-bin / recycling-bin / rubbish-bin)
 *                 followed by "Day, DD Mon YYYY" dates.
 */

import type { BinAddress, BinCollection } from '../types';
import { htmlScrapeAdapter } from '../factories/html-scrape';

const GSS_CODE = 'S12000045';
const BASE_URL = 'https://www.eastdunbarton.gov.uk';
const COLLECTIONS_PATH =
  '/services/a-z-of-services/bins-waste-and-recycling/bins-and-recycling/collections/';

const HEADERS = {
  'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 ' +
    '(KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
  'Accept': 'text/html,application/xhtml+xml',
  'Accept-Language': 'en-GB,en;q=0.9',
  'Referer': `${BASE_URL}${COLLECTIONS_PATH}`,
};

const CLASS_TYPE_MAP: Record<string, BinCollection['bin_type']> = {
  'food-caddy':    'food',
  'plastic-bin':   'garden',
  'recycling-bin': 'recycling',
  'rubbish-bin':   'general',
};

const CLASS_COLOUR_MAP: Record<string, string> = {
  'food-caddy':    'green',
  'plastic-bin':   'brown',
  'recycling-bin': 'blue',
  'rubbish-bin':   'grey',
};

const CLASS_LABEL_MAP: Record<string, string> = {
  'food-caddy':    'Food caddy',
  'plastic-bin':   'Brown bin',
  'recycling-bin': 'Blue recycling bin',
  'rubbish-bin':   'Grey rubbish bin',
};

const MONTHS: Record<string, string> = {
  january: '01', february: '02', march: '03', april: '04',
  may: '05', june: '06', july: '07', august: '08',
  september: '09', october: '10', november: '11', december: '12',
};

function parseDate(raw: string): string | null {
  const m = raw.match(/(\d{1,2})\s+([A-Za-z]+)\s+(\d{4})/);
  if (!m) return null;
  const mo = MONTHS[m[2].toLowerCase()];
  return mo ? `${m[3]}-${mo}-${m[1].padStart(2, '0')}` : null;
}

export const eastDunbartonshireAdapter = htmlScrapeAdapter({
  gss_code: GSS_CODE,

  addressUrl: (postcode) =>
    `${BASE_URL}${COLLECTIONS_PATH}?uprnSearch=true&address=${encodeURIComponent(postcode)}`,
  addressRequestInit: () => ({ headers: HEADERS }),
  parseAddresses: (html, postcode): BinAddress[] => {
    const out: BinAddress[] = [];
    const re = /href="\?uprn=(\d+)[^"]*"[^>]*>[\s\S]*?<strong>([^<]+)<\/strong>[\s\S]*?<span>([^<]+)<\/span>/gi;
    let m: RegExpExecArray | null;
    while ((m = re.exec(html)) !== null) {
      const uprn = m[1].trim();
      const street = m[2].trim().replace(/\s+/g, ' ');
      const pc = m[3].trim();
      if (uprn && street) out.push({ uprn, display: `${street}, ${pc}`, postcode });
    }
    return out;
  },

  collectionUrl: (address) =>
    `${BASE_URL}${COLLECTIONS_PATH}?uprn=${encodeURIComponent(address.uprn)}`,
  collectionRequestInit: () => ({ headers: HEADERS }),
  parseCollections: (html): BinCollection[] => {
    const out: BinCollection[] = [];
    const seen = new Set<string>();

    for (const [cssClass, bin_type] of Object.entries(CLASS_TYPE_MAP)) {
      const colour = CLASS_COLOUR_MAP[cssClass] ?? 'unknown';
      const label = CLASS_LABEL_MAP[cssClass] ?? cssClass;
      const frequency: BinCollection['frequency'] =
        bin_type === 'general' ? 'fortnightly' : 'weekly';

      const re = new RegExp(
        `class="[^"]*${cssClass}[^"]*"[\\s\\S]{0,600}?([A-Z][a-z]+day,\\s*\\d{1,2}\\s+[A-Z][a-z]+\\s+\\d{4})`,
        'gi',
      );
      let m: RegExpExecArray | null;
      while ((m = re.exec(html)) !== null) {
        const iso = parseDate(m[1]);
        if (!iso) continue;
        const key = `${iso}:${bin_type}`;
        if (seen.has(key)) continue;
        seen.add(key);
        out.push({ bin_type, date: iso, colour, frequency, notes: label });
      }
    }
    return out;
  },

  dedupe: false,
});

export { GSS_CODE as EAST_DUNBARTONSHIRE_GSS_CODE };
