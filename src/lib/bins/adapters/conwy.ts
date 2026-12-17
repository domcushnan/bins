/**
 * Conwy County Borough Council bin day adapter.
 * GSS: W06000003
 *
 * Two plain calls on conwy.gov.uk/Contensis-Forms/erf:
 *   1. POST /collection-address-soap.asp?ilangid=1 with pcode={pc}
 *      → HTML with <a href=".../collection-result-soap...?uprn=NNN">address</a>
 *   2. GET /collection-result-soap-xmas2026.asp?ilangid=1&uprn={uprn}
 *      → HTML with .containererf blocks containing #content (date) + #main1 (bin types)
 */

import type { BinAddress, BinCollection } from '../types';
import { htmlScrapeAdapter } from '../factories/html-scrape';

const GSS_CODE = 'W06000003';

const BASE = 'https://www.conwy.gov.uk/Contensis-Forms/erf';
const ADDRESS_URL = `${BASE}/collection-address-soap.asp?ilangid=1`;
const RESULT_URL = `${BASE}/collection-result-soap-xmas2026.asp`;

const TYPE_PATTERNS: ReadonlyArray<readonly [RegExp, BinCollection['bin_type']]> = [
  [/recycle\s*(?:&|and)\s*food\s*waste|recycl.*food|food.*recycl/i, 'recycling'],
  [/recycl/i, 'recycling'],
  [/food\s*waste/i, 'food'],
  [/garden\s*waste/i, 'garden'],
  [/glass/i, 'glass'],
  [/clinical|medical/i, 'clinical'],
  [/refuse|general|residual|black|grey|wheelie|rubbish/i, 'general'],
];

const COLOUR_PATTERNS: ReadonlyArray<readonly [RegExp, string]> = [
  [/black/i, 'black'],
  [/blue/i, 'blue'],
  [/green/i, 'green'],
  [/brown/i, 'brown'],
  [/purple/i, 'purple'],
  [/red/i, 'red'],
  [/yellow/i, 'yellow'],
  [/silver|grey|gray/i, 'grey'],
  [/orange/i, 'orange'],
];

function inferBinType(text: string): BinCollection['bin_type'] {
  for (const [re, t] of TYPE_PATTERNS) if (re.test(text)) return t;
  return 'other';
}
function inferColour(text: string): string {
  for (const [re, c] of COLOUR_PATTERNS) if (re.test(text)) return c;
  if (/recycle|food/i.test(text)) return 'blue';
  if (/garden/i.test(text)) return 'green';
  if (/refuse/i.test(text)) return 'black';
  return 'unknown';
}
function inferFrequency(text: string): BinCollection['frequency'] {
  if (/weekly/i.test(text)) return 'weekly';
  if (/fortnightly|every.two.weeks?|2.weekly/i.test(text)) return 'fortnightly';
  if (/monthly|every.month/i.test(text)) return 'monthly';
  return 'unknown';
}

function parseDmy(raw: string): string | null {
  const m = raw.match(/(\d{1,2})\/(\d{1,2})\/(\d{4})/);
  if (!m) return null;
  return `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`;
}

function stripHtml(html: string): string {
  return html
    .replace(/<[^>]+>/g, ' ')
    .replace(/&amp;/g, '&').replace(/&nbsp;/g, ' ')
    .replace(/&lt;/g, '<').replace(/&gt;/g, '>')
    .replace(/\s+/g, ' ').trim();
}

function parseAddresses(html: string, postcode: string): BinAddress[] {
  const out: BinAddress[] = [];
  const LINK_RE = /href="collection-result-soap[^"]*[?&]uprn=(\d+)[^"]*"[^>]*>([\s\S]*?)<\/a>/gi;
  let m: RegExpExecArray | null;
  while ((m = LINK_RE.exec(html)) !== null) {
    const display = stripHtml(m[2]);
    if (m[1] && display) out.push({ uprn: m[1], display, postcode });
  }
  return out;
}

function parseCollections(html: string): BinCollection[] {
  const out: BinCollection[] = [];
  const blocks = html.split('<div class="containererf">');

  for (let i = 1; i < blocks.length; i++) {
    const block = blocks[i];

    const dateMatch = block.match(/<div\s+id="content"[^>]*>([\s\S]*?)<\/div>/i);
    if (!dateMatch) continue;
    const iso = parseDmy(stripHtml(dateMatch[1]));
    if (!iso) continue;

    const main1Match = block.match(/<div\s+id="main1"[^>]*>([\s\S]*?)<\/div>\s*<div class="c">/i);
    if (!main1Match) continue;

    const LI_RE = /<li>([\s\S]*?)<\/li>/gi;
    let liMatch: RegExpExecArray | null;
    while ((liMatch = LI_RE.exec(main1Match[1])) !== null) {
      const itemText = stripHtml(liMatch[1]);
      if (!itemText) continue;
      out.push({
        bin_type: inferBinType(itemText),
        date: iso,
        colour: inferColour(itemText),
        frequency: inferFrequency(itemText),
        notes: itemText.slice(0, 200) || undefined,
      });
    }
  }

  // Council-specific dedup includes notes (same type can appear on same day from
  // different blocks with different service text).
  const seen = new Set<string>();
  return out.filter(c => {
    const key = `${c.date}:${c.bin_type}:${c.notes ?? ''}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

export const conwyAdapter = htmlScrapeAdapter({
  gss_code: GSS_CODE,
  addressUrl: () => ADDRESS_URL,
  addressRequestInit: (postcode) => ({
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: `pcode=${encodeURIComponent(postcode)}`,
  }),
  parseAddresses,
  collectionUrl: (address) => `${RESULT_URL}?ilangid=1&uprn=${encodeURIComponent(address.uprn)}`,
  parseCollections,
  baseHeaders: {
    'Referer': 'https://www.conwy.gov.uk/en/resident/recycling-and-waste/check-my-collection-day.aspx',
  },
  dedupe: false,
});

export { GSS_CODE as CONWY_GSS_CODE };
