/**
 * North Tyneside Council bin day adapter.
 * GSS: E08000022
 *
 *   Address: POST /waste-collection-schedule/search with postcode body.
 *            Response is JSON {addresses|results|data:[…]} or HTML
 *            <option>s — parse both shapes. On non-OK falls back to a
 *            UPRN placeholder.
 *   Collection: GET /waste-collection-schedule/view/{uprn}
 *               → HTML <li.waste-collection__day> with <time datetime>
 *                 + type/colour spans.
 */

import type { BinAdapter } from './base';
import type { BinAddress, BinCollection } from '../types';
import { htmlScrapeAdapter } from '../factories/html-scrape';
import { dedupeCollections } from '../parsing';

export const NORTH_TYNESIDE_GSS_CODE = 'E08000022';

const BASE_URL = 'https://www.northtyneside.gov.uk';
const SCHEDULE_URL = `${BASE_URL}/waste-collection-schedule/view`;
const ADDRESS_SEARCH_URL = `${BASE_URL}/waste-collection-schedule/search`;

const BROWSER_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 ' +
  '(KHTML, like Gecko) Chrome/134.0.0.0 Safari/537.36';

const BIN_TYPE_MAP: Array<[RegExp, BinCollection['bin_type']]> = [
  [/recycl.*food|food.*recycl/i, 'recycling'],
  [/recycl/i, 'recycling'],
  [/food/i, 'food'],
  [/garden|green\s*waste/i, 'garden'],
  [/glass/i, 'glass'],
  [/clinical|medical/i, 'clinical'],
  [/general|residual|refuse|black|grey|wheelie|rubbish|non.recycl/i, 'general'],
];

const COLOUR_MAP: Array<[RegExp, string]> = [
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

function inferBinType(t: string): BinCollection['bin_type'] {
  for (const [re, type] of BIN_TYPE_MAP) if (re.test(t)) return type;
  return 'other';
}
function inferColour(t: string): string {
  for (const [re, c] of COLOUR_MAP) if (re.test(t)) return c;
  return 'unknown';
}

const collectionImpl = htmlScrapeAdapter({
  gss_code: NORTH_TYNESIDE_GSS_CODE,

  addressUrl: () => BASE_URL,
  parseAddresses: () => [],

  collectionUrl: (address) => `${SCHEDULE_URL}/${address.uprn}`,
  collectionRequestInit: () => ({
    headers: {
      'Accept': 'text/html, */*',
      'User-Agent': BROWSER_UA,
      'Referer': `${BASE_URL}/waste-collection-schedule`,
    },
  }),
  parseCollections: (html): BinCollection[] => {
    const out: BinCollection[] = [];
    const liRe = /<li[^>]*waste-collection__day[^>]*>([\s\S]*?)<\/li>/gi;
    let lm: RegExpExecArray | null;
    while ((lm = liRe.exec(html)) !== null) {
      const block = lm[1];
      const dateMatch = block.match(/datetime="(\d{4}-\d{2}-\d{2})"/i);
      const iso = dateMatch?.[1];
      if (!iso) continue;

      const typeMatch = block.match(/waste-collection__day--type[^>]*>([\s\S]*?)<\/span>/i);
      const rawType = typeMatch
        ? typeMatch[1].replace(/<[^>]+>[\s\S]*?<\/[^>]+>/g, '').replace(/<[^>]+>/g, '').trim()
        : '';
      const colourMatch = block.match(/waste-collection__day--colour[^>]*>([\s\S]*?)<\/span>/i);
      const rawColour = colourMatch ? colourMatch[1].replace(/<[^>]+>/g, '').trim() : '';

      const bin_type = inferBinType(rawType || rawColour);
      out.push({
        bin_type,
        date: iso,
        colour: rawColour ? inferColour(rawColour) : inferColour(rawType),
        frequency: bin_type === 'food' ? 'weekly' : 'fortnightly',
        notes: rawType || undefined,
      });
    }
    return dedupeCollections(out);
  },

  dedupe: false,
});

async function tryAddressSearch(postcode: string): Promise<BinAddress[] | null> {
  const res = await fetch(ADDRESS_SEARCH_URL, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded',
      'Accept': 'application/json, text/html, */*',
      'User-Agent': BROWSER_UA,
      'Referer': `${BASE_URL}/waste-collection-schedule`,
      'X-Requested-With': 'XMLHttpRequest',
    },
    body: new URLSearchParams({ postcode }).toString(),
  }).catch(() => null);
  if (!res) return null;
  if (!res.ok) return null;

  const text = await res.text().catch(() => '');
  if (!text) return [];

  // Try JSON shape.
  try {
    const json = JSON.parse(text) as unknown;
    if (Array.isArray(json)) {
      return (json as Array<Record<string, unknown>>)
        .filter(item => item['uprn'])
        .map(item => ({
          uprn: String(item['uprn']),
          display: String(item['address'] ?? item['display'] ?? item['name'] ?? item['uprn']),
          postcode,
        }));
    }
    const obj = json as Record<string, unknown>;
    const arr = (obj['addresses'] ?? obj['results'] ?? obj['data']) as
      Array<Record<string, unknown>> | undefined;
    if (Array.isArray(arr)) {
      return arr
        .filter(item => item['uprn'])
        .map(item => ({
          uprn: String(item['uprn']),
          display: String(item['address'] ?? item['display'] ?? item['uprn']),
          postcode,
        }));
    }
  } catch { /* fall through to HTML <option> parse */ }

  const out: BinAddress[] = [];
  const optRe = /value="(\d+)"[^>]*>([\s\S]*?)<\/option>/gi;
  let m: RegExpExecArray | null;
  while ((m = optRe.exec(text)) !== null) {
    const uprn = m[1];
    const display = m[2].replace(/<[^>]+>/g, '').trim();
    if (uprn && uprn !== '0' && display) out.push({ uprn, display, postcode });
  }
  return out;
}

export const northTynesideAdapter: BinAdapter = {
  async lookupAddresses(postcode: string): Promise<BinAddress[]> {
    const pc = postcode.trim().toUpperCase().replace(/\s+/, ' ');
    const result = await tryAddressSearch(pc);
    if (result === null) {
      return [{
        uprn: '',
        display: `${pc} — enter your UPRN (find at https://uprn.uk)`,
        postcode: pc,
      }];
    }
    return result;
  },
  getCollections: collectionImpl.getCollections,
};
