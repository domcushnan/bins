/**
 * County Durham (Durham County Council) bin day adapter.
 * GSS: E06000047
 *
 * JSON-RPC endpoint at /apiserver/ajaxlibrary/ that returns XML-in-JSON:
 *
 *   Address: method=durham.Localities.PostcodeLookup
 *            → result: XML with <uprn>, <formatted_address>, <postcode> lists.
 *   Collection: method=durham.Localities.GetBartecCalendar
 *               → result: SOAP XML with <Job> blocks containing
 *                 <Name> + <ScheduledStart>.
 */

import type { BinAddress, BinCollection } from '../types';
import { jsonApiAdapter } from '../factories/json-api';
import { dedupeCollections } from '../parsing';

const GSS_CODE = 'E06000047';
const RPC_URL = 'https://www.durham.gov.uk/apiserver/ajaxlibrary/';
const RPC_NAME = 'V2 AJAX End Point Library Worker';

const BROWSER_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 ' +
  '(KHTML, like Gecko) Chrome/134.0.0.0 Safari/537.36';

const BIN_TYPE_MAP: Array<[RegExp, BinCollection['bin_type']]> = [
  [/food/i, 'food'],
  [/recycl|paper|card|plastic|metal/i, 'recycling'],
  [/garden|green\s*waste/i, 'garden'],
  [/glass/i, 'glass'],
  [/clinical|medical/i, 'clinical'],
  [/general|residual|refuse|black|grey|rubbish|household/i, 'general'],
];

const COLOUR_MAP: Array<[RegExp, string]> = [
  [/black/i, 'black'],
  [/blue/i, 'blue'],
  [/green/i, 'green'],
  [/brown/i, 'brown'],
  [/purple/i, 'purple'],
  [/red/i, 'red'],
  [/grey|gray/i, 'grey'],
];

function inferBinType(t: string): BinCollection['bin_type'] {
  for (const [re, type] of BIN_TYPE_MAP) if (re.test(t)) return type;
  return 'other';
}
function inferColour(t: string): string {
  for (const [re, c] of COLOUR_MAP) if (re.test(t)) return c;
  return 'unknown';
}

function extractAll(xml: string, tag: string): string[] {
  const re = new RegExp(`<${tag}[^>]*>([\\s\\S]*?)<\\/${tag}>`, 'gi');
  const out: string[] = [];
  let m: RegExpExecArray | null;
  while ((m = re.exec(xml)) !== null) {
    out.push(m[1].replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').trim());
  }
  return out;
}

function extractFirst(xml: string, tag: string): string | null {
  return extractAll(xml, tag)[0] ?? null;
}

let rpcId = 1;

function rpcBody(method: string, params: Record<string, string>): string {
  return JSON.stringify({
    jsonrpc: '2.0',
    method,
    params,
    id: String(rpcId++),
    name: RPC_NAME,
  });
}

const RPC_HEADERS = {
  'Content-Type': 'application/json',
  'Accept': 'application/json, text/plain, */*',
  'User-Agent': BROWSER_UA,
  'Referer': 'https://www.durham.gov.uk/',
  'Origin': 'https://www.durham.gov.uk',
};

export const countyDurhamAdapter = jsonApiAdapter({
  gss_code: GSS_CODE,

  addressUrl: () => RPC_URL,
  addressRequestInit: (postcode) => ({
    method: 'POST',
    headers: RPC_HEADERS,
    body: rpcBody('durham.Localities.PostcodeLookup', { postcode }),
  }),
  parseAddresses: (json, postcode): BinAddress[] => {
    const xml = (json as { result?: string }).result;
    if (typeof xml !== 'string' || !xml) return [];

    const uprns = extractAll(xml, 'uprn');
    const addresses = extractAll(xml, 'formatted_address');
    const postcodes = extractAll(xml, 'postcode');
    if (uprns.length === 0) return [];

    return uprns.map((uprn, i) => ({
      uprn: uprn.trim(),
      display: (addresses[i] ?? '').trim() || uprn,
      postcode: (postcodes[i] ?? postcode).trim(),
    })).filter(a => a.uprn);
  },

  collectionUrl: () => RPC_URL,
  collectionRequestInit: (address) => ({
    method: 'POST',
    headers: RPC_HEADERS,
    body: rpcBody('durham.Localities.GetBartecCalendar', { uprn: address.uprn }),
  }),
  parseCollections: (json): BinCollection[] => {
    const xml = (json as { result?: string }).result;
    if (typeof xml !== 'string' || !xml) return [];

    const today = new Date().toISOString().slice(0, 10);
    const cutoff = new Date();
    cutoff.setDate(cutoff.getDate() + 56);
    const cutoffStr = cutoff.toISOString().slice(0, 10);

    const out: BinCollection[] = [];
    const jobRe = /<Job>([\s\S]*?)<\/Job>/gi;
    let m: RegExpExecArray | null;
    while ((m = jobRe.exec(xml)) !== null) {
      const name = extractFirst(m[1], 'Name') ?? '';
      const scheduledStart = extractFirst(m[1], 'ScheduledStart') ?? '';
      if (!name || !scheduledStart) continue;

      const date = scheduledStart.slice(0, 10);
      if (date < today || date > cutoffStr) continue;

      out.push({
        bin_type: inferBinType(name),
        date,
        colour: inferColour(name),
        frequency: 'fortnightly',
        notes: name,
      });
    }
    return dedupeCollections(out);
  },
});

export { GSS_CODE as COUNTY_DURHAM_GSS_CODE };
