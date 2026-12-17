/**
 * Stoke-on-Trent City Council bin day adapter.
 * GSS: E06000021
 *
 * Bartec XML endpoint accepting both ?Postcode= and ?UPRN= on the same path:
 *
 *   Address: ?Postcode=... → XML with single <UPRN> + <AddressLine>.
 *   Collection: ?UPRN={uprn} → XML <BinRound> blocks
 *                  ({<Bin>label</Bin>, <DateTime>DD/MM/YYYY HH:MM:SS</DateTime>}).
 */

import type { BinAddress, BinCollection } from '../types';
import { htmlScrapeAdapter } from '../factories/html-scrape';
import { dedupeCollections } from '../parsing';

export const GSS_CODE = 'E06000021';

const BARTEC_URL =
  'https://www.stoke.gov.uk/jadu/custom/webserviceLookUps/BarTecWebServices_missed_bin_calendar.php';
const REFERER = 'https://www.stoke.gov.uk/homepage/121/bin_day_calendar_view';

const BROWSER_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 ' +
  '(KHTML, like Gecko) Chrome/134.0.0.0 Safari/537.36';

const BIN_TYPE_MAP: Array<[RegExp, BinCollection['bin_type']]> = [
  [/organic|food/i, 'food'],
  [/rec\s*240|recycl/i, 'recycling'],
  [/garden|green\s+waste/i, 'garden'],
  [/glass/i, 'glass'],
  [/clinical|medical/i, 'clinical'],
  [/residual|general|domestic|rubbish|grey|gray|black/i, 'general'],
];

const COLOUR_MAP: Array<[RegExp, string]> = [
  [/rec\s*240|recycl/i, 'blue'],
  [/residual|general|domestic/i, 'grey'],
  [/green|garden/i, 'green'],
  [/brown|organic|food/i, 'brown'],
  [/glass/i, 'clear'],
  [/black/i, 'black'],
];

function inferBinType(t: string): BinCollection['bin_type'] {
  for (const [re, type] of BIN_TYPE_MAP) if (re.test(t)) return type;
  return 'other';
}
function inferColour(t: string): string {
  for (const [re, c] of COLOUR_MAP) if (re.test(t)) return c;
  return 'unknown';
}

function xmlFirst(xml: string, tag: string): string | null {
  const m = xml.match(new RegExp(`<${tag}[^>]*>([^<]*)<\/${tag}>`, 'i'));
  return m ? m[1].trim() : null;
}

function parseStokeDate(raw: string): string | null {
  const m = raw.trim().match(/^(\d{2})\/(\d{2})\/(\d{4})/);
  return m ? `${m[3]}-${m[2]}-${m[1]}` : null;
}

const COMMON_HEADERS = {
  'User-Agent': BROWSER_UA,
  'Accept': 'application/xml, text/xml, */*',
  'Referer': REFERER,
};

export const stokeAdapter = htmlScrapeAdapter({
  gss_code: GSS_CODE,

  addressUrl: (postcode) =>
    `${BARTEC_URL}?Postcode=${encodeURIComponent(postcode.replace(/\s+/g, '+'))}`,
  addressRequestInit: () => ({ headers: COMMON_HEADERS }),
  parseAddresses: (xml, postcode): BinAddress[] => {
    const uprn = xmlFirst(xml, 'UPRN');
    const addressLine = xmlFirst(xml, 'AddressLine');
    if (!uprn || !addressLine) return [];
    return [{
      uprn,
      display: addressLine.replace(/\s+/g, ' ').trim(),
      postcode,
    }];
  },

  collectionUrl: (address) =>
    `${BARTEC_URL}?UPRN=${String(address.uprn).replace(/\D/g, '')}`,
  collectionRequestInit: () => ({ headers: COMMON_HEADERS }),
  parseCollections: (xml): BinCollection[] => {
    const out: BinCollection[] = [];
    const today = new Date().toISOString().slice(0, 10);
    const cutoff = new Date();
    cutoff.setDate(cutoff.getDate() + 56);
    const cutoffStr = cutoff.toISOString().slice(0, 10);

    const blockRe = /<BinRound>([\s\S]*?)<\/BinRound>/gi;
    let block: RegExpExecArray | null;
    while ((block = blockRe.exec(xml)) !== null) {
      const chunk = block[1];
      const rawBin = xmlFirst(chunk, 'Bin') ?? '';
      const rawDate = xmlFirst(chunk, 'DateTime') ?? '';
      const iso = parseStokeDate(rawDate);
      if (!iso || iso < today || iso > cutoffStr) continue;

      out.push({
        bin_type: inferBinType(rawBin),
        date: iso,
        colour: inferColour(rawBin),
        frequency: 'fortnightly',
        notes: rawBin || undefined,
      });
    }
    return dedupeCollections(out);
  },

  dedupe: false,
});

export { GSS_CODE as STOKE_GSS_CODE };
