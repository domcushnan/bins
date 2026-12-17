/**
 * Rhondda Cynon Taf County Borough Council bin day adapter.
 * GSS: W06000016
 *
 * Two plain GETs on the council site. The page moved in late 2026; the old
 * Contensis-origin URL now 301s to the new path and drops the query string.
 *   1. ?Postcode={pc}  → <select name="SelectedAddress"> dropdown
 *   2. ?uprn={uprn}   → <table class="waste-table"> with CSS-class-tagged
 *                       bin-type cells + "Friday 15th of May 2026" dates
 */

import type { BinAddress, BinCollection } from '../types';
import { htmlScrapeAdapter } from '../factories/html-scrape';

const GSS_CODE = 'W06000016';

const BASE_URL =
  'https://www.rctcbc.gov.uk/EN/Resident/RecyclingandWasteServices/Findyourrecyclingandwastecollectionday.aspx';

const CLASS_TO_TYPE: Record<string, BinCollection['bin_type']> = {
  recycling: 'recycling',
  foodwaste: 'food',
  blackbag: 'general',
  garden: 'garden',
  glass: 'glass',
  clinical: 'clinical',
};

const NAME_TO_TYPE: ReadonlyArray<readonly [RegExp, BinCollection['bin_type']]> = [
  [/recycl/i, 'recycling'],
  [/food/i, 'food'],
  [/black\s*bag|general|residual/i, 'general'],
  [/garden|green\s*waste/i, 'garden'],
  [/glass/i, 'glass'],
  [/clinical|medical/i, 'clinical'],
];

const CLASS_TO_COLOUR: Record<string, string> = {
  recycling: 'clear',
  foodwaste: 'green',
  blackbag: 'black',
  garden: 'green',
  glass: 'blue',
  clinical: 'yellow',
};

function inferBinType(cssClass: string, name: string): BinCollection['bin_type'] {
  for (const [suffix, t] of Object.entries(CLASS_TO_TYPE)) if (cssClass.includes(suffix)) return t;
  for (const [re, t] of NAME_TO_TYPE) if (re.test(name)) return t;
  return 'other';
}
function inferColour(cssClass: string): string {
  for (const [suffix, c] of Object.entries(CLASS_TO_COLOUR)) if (cssClass.includes(suffix)) return c;
  return 'unknown';
}

function parseRctDate(raw: string): string | null {
  const months: Record<string, string> = {
    january: '01', february: '02', march: '03', april: '04',
    may: '05', june: '06', july: '07', august: '08',
    september: '09', october: '10', november: '11', december: '12',
  };
  const m =
    raw.match(/(\d{1,2})(?:st|nd|rd|th)?\s+of\s+([A-Za-z]+)\s+(\d{4})/i) ??
    raw.match(/(\d{1,2})(?:st|nd|rd|th)?\s+([A-Za-z]+)\s+(\d{4})/i);
  if (!m) return null;
  const moNum = months[m[2].toLowerCase()];
  return moNum ? `${m[3]}-${moNum}-${m[1].padStart(2, '0')}` : null;
}

function parseAddresses(html: string, postcode: string): BinAddress[] {
  const selectMatch = html.match(
    /<select[^>]*name=["']SelectedAddress["'][^>]*>([\s\S]*?)<\/select>/i,
  );
  if (!selectMatch) return [];

  const out: BinAddress[] = [];
  const OPTION_RE = /<option[^>]+value="(\d+)"[^>]*>([\s\S]*?)<\/option>/gi;
  let m: RegExpExecArray | null;
  while ((m = OPTION_RE.exec(selectMatch[1])) !== null) {
    const display = m[2]
      .replace(/<[^>]+>/g, '').replace(/&amp;/g, '&').replace(/&nbsp;/g, ' ')
      .replace(/\s+/g, ' ').trim();
    if (m[1] && display) out.push({ uprn: m[1], display, postcode });
  }
  return out;
}

function parseCollections(html: string): BinCollection[] {
  const tableMatch = html.match(
    /<table[^>]*class=["'][^"']*waste-table[^"']*["'][^>]*>([\s\S]*?)<\/table>/i,
  );
  const scope = tableMatch ? tableMatch[1] : html;

  const out: BinCollection[] = [];
  const ROW_RE = /<tr[^>]*>([\s\S]*?)<\/tr>/gi;
  let row: RegExpExecArray | null;
  while ((row = ROW_RE.exec(scope)) !== null) {
    const cellMatch =
      row[1].match(/<td[^>]+class='([^']+)'[^>]*>([\s\S]*?)<\/td>/i) ??
      row[1].match(/<td[^>]+class="([^"]+)"[^>]*>([\s\S]*?)<\/td>/i);
    if (!cellMatch) continue;

    const cssClass = cellMatch[1].toLowerCase();
    const cellInner = cellMatch[2].replace(/<[^>]+>/g, '').trim();

    const dateCellMatch = row[1].match(
      /<td[^>]*class=['"][^'"]*['"][^>]*>[\s\S]*?<\/td>\s*<td[^>]*>([\s\S]*?)<\/td>/i,
    );
    if (!dateCellMatch) continue;

    const iso = parseRctDate(dateCellMatch[1].replace(/<[^>]+>/g, '').trim());
    if (!iso) continue;

    const bin_type = inferBinType(cssClass, cellInner);
    out.push({
      bin_type,
      date: iso,
      colour: inferColour(cssClass),
      frequency: bin_type === 'general' ? 'fortnightly' : 'weekly',
      notes: `${cellInner} — next collection`,
    });
  }
  return out;
}

export const rhonddaCynonTafAdapter = htmlScrapeAdapter({
  gss_code: GSS_CODE,
  addressUrl: (postcode) => `${BASE_URL}?Postcode=${encodeURIComponent(postcode)}`,
  parseAddresses,
  collectionUrl: (address) => `${BASE_URL}?uprn=${encodeURIComponent(address.uprn)}`,
  parseCollections,
  dedupe: false,
});

export { GSS_CODE as RHONDDA_CYNON_TAF_GSS_CODE };
