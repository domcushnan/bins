/**
 * Gwynedd County Council bin day adapter.
 * GSS: W06000002
 *
 * Server-rendered ASP.NET MVC on diogel.gwynedd.llyw.cymru:
 *   1. POST /Daearyddol/en/ChwilioCyfeiriad with CodPost={postcode}
 *      → HTML with <a href="/Daearyddol/en/ChwilioCyfeiriad/Dewis/LleDwinByw/{UPRN}">addr</a>
 *   2. GET /Daearyddol/en/LleDwinByw/Index/{UPRN}
 *      → HTML with waste section containing
 *        "Blue box / food waste: Friday 15/05/2026" lines
 *
 * https://www.gwynedd.llyw.cymru/en-gb/bins-recycling/when-is-my-waste-collected
 */

import {collectionDateKey} from '../collection-time';
import {dedupeCollections} from '../parsing';
import type { BinAddress, BinCollection } from '../types';
import { htmlScrapeAdapter } from '../factories/html-scrape';

const GSS_CODE = 'W06000002';
const BASE_URL = 'https://diogel.gwynedd.llyw.cymru';
const SEARCH_URL = `${BASE_URL}/Daearyddol/en/ChwilioCyfeiriad`;
const DETAIL_URL = `${BASE_URL}/Daearyddol/en/LleDwinByw/Index`;

const TYPE_PATTERNS: ReadonlyArray<readonly [RegExp, BinCollection['bin_type']]> = [
  [/blue\s+box/i, 'recycling'],
  [/green\s+bin/i, 'general'],
  [/brown\s+bin|garden/i, 'garden'],
  [/glass/i, 'glass'],
  [/clinical|medical/i, 'clinical'],
  [/recycl/i, 'recycling'],
  [/food/i, 'food'],
  [/general|residual|black|grey/i, 'general'],
];

const COLOUR_PATTERNS: ReadonlyArray<readonly [RegExp, string]> = [
  [/blue/i, 'blue'],
  [/green/i, 'green'],
  [/brown/i, 'brown'],
  [/black/i, 'black'],
  [/grey|gray|silver/i, 'grey'],
  [/purple/i, 'purple'],
  [/red/i, 'red'],
  [/yellow/i, 'yellow'],
  [/orange/i, 'orange'],
];

function inferBinType(label: string): BinCollection['bin_type'] {
  for (const [re, t] of TYPE_PATTERNS) if (re.test(label)) return t;
  return 'other';
}
function inferColour(label: string): string {
  for (const [re, c] of COLOUR_PATTERNS) if (re.test(label)) return c;
  return 'unknown';
}
function inferFrequency(label: string): BinCollection['frequency'] {
  if (/blue\s+box|food\s+waste/i.test(label)) return 'weekly';
  if (/green\s+bin/i.test(label)) return 'three-weekly';
  if (/brown\s+bin|garden/i.test(label)) return 'fortnightly';
  return 'unknown';
}

function parseDdMmYyyy(raw: string): string | null {
  const m = raw.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  if (!m) return null;
  return `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`;
}

function decodeEntities(text: string): string {
  return text
    .replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCharCode(parseInt(h, 16)));
}

function parseAddresses(html: string, postcode: string): BinAddress[] {
  const out: BinAddress[] = [];
  const RE = /href="\/Daearyddol\/en\/ChwilioCyfeiriad\/Dewis\/LleDwinByw\/(\d+)">([\s\S]*?)<\/a>/g;
  let m: RegExpExecArray | null;
  while ((m = RE.exec(html)) !== null) {
    const display = decodeEntities(m[2].trim());
    const pcMatch = display.match(/([A-Z]{1,2}\d{1,2}[A-Z]?\s+\d[A-Z]{2})$/i);
    out.push({
      uprn: m[1],
      display,
      postcode: pcMatch ? pcMatch[1].toUpperCase() : postcode,
    });
  }
  return out;
}

export function gwyneddCollections(html: string): BinCollection[] {
  const sectionMatch = html.match(/<h3>Waste collection<\/h3>([\s\S]*?)<\/section>/i);
  if (!sectionMatch) return [];

  const text = sectionMatch[1]
    .replace(/<[^>]+>/g, ' ')
    .replace(/&amp;/g, '&').replace(/&nbsp;/g, ' ')
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)))
    .replace(/&[a-z]+;/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  const LINE_RE = /([A-Za-z][^:]+):\s+(?:Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday)\s+(\d{1,2}\/\d{1,2}\/\d{4})/gi;
  const out: BinCollection[] = [];
  let m: RegExpExecArray | null;
  while ((m = LINE_RE.exec(text)) !== null) {
    const label = m[1].trim();
    const iso = parseDdMmYyyy(m[2]);
    if (!iso || !collectionDateKey(iso)) continue;
    const bin_type=inferBinType(label);
    const food=/food\s+waste/i.test(label);
    if(bin_type==='recycling' && food){
      out.push({bin_type:'food',date:iso,colour:'brown',frequency:'weekly',dateSource:'council'});
    }
    out.push({
      bin_type,
      date: iso,
      colour: bin_type==='food'?'brown':inferColour(label),
      frequency: inferFrequency(label),
      dateSource:'council',
      ...(bin_type==='garden'?{notes:'Subscribers only'}:{}),
    });
  }
  return dedupeCollections(out);
}

export const gwyneddAdapter = htmlScrapeAdapter({
  gss_code: GSS_CODE,
  addressUrl: () => SEARCH_URL,
  addressRequestInit: (postcode) => ({
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: `CodPost=${encodeURIComponent(postcode)}`,
    redirect: 'follow',
  }),
  parseAddresses,
  collectionUrl: (address) => `${DETAIL_URL}/${encodeURIComponent(address.uprn)}`,
  collectionRequestInit: () => ({ redirect: 'follow' }),
  parseCollections:gwyneddCollections,
});

export { GSS_CODE as GWYNEDD_GSS_CODE };
