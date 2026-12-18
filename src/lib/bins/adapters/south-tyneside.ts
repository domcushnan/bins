/**
 * South Tyneside Metropolitan Borough Council bin day adapter.
 * GSS: E08000023
 *
 * JSON-RPC at /apiserver/ajaxlibrary/ (same server-side library shape as
 * county-durham — different methods).
 *
 *   Address: method=stc.common.snippets.getAddressList
 *            params: { postcode, localonly:"true" }
 *            → { result: { ReturnedList: [{ UPRN, Address }] } }.
 *            Falls back to UPRN placeholder when the API needs a same-origin
 *            session cookie (HTTP 403).
 *   Collection: method=stc.waste.collections.getDates
 *               params: { addresscode: "{UPRN}|{Address}" }
 *               → { result: { SortedCollections: [{ Collections: [{ Type, DateString }] }] } }.
 */

import type { BinAdapter } from './base';
import type { BinAddress, BinCollection } from '../types';
import { jsonApiAdapter } from '../factories/json-api';
import { dedupeCollections } from '../parsing';

export const SOUTH_TYNESIDE_GSS_CODE = 'E08000023';

const API_URL = 'https://www.southtyneside.gov.uk/apiserver/ajaxlibrary/';

const BROWSER_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 ' +
  '(KHTML, like Gecko) Chrome/134.0.0.0 Safari/537.36';

const BIN_TYPE_MAP: Array<[RegExp, BinCollection['bin_type']]> = [
  [/household|non.recycl/i, 'general'],
  [/recycl.*food|food.*recycl/i, 'recycling'],
  [/recycl/i, 'recycling'],
  [/food/i, 'food'],
  [/garden|green\s*waste/i, 'garden'],
  [/glass/i, 'glass'],
  [/clinical|medical/i, 'clinical'],
  [/general|residual|refuse|black|grey|wheelie|rubbish|non.recycl/i, 'general'],
];

const COLOUR_MAP: Array<[RegExp, string]> = [
  [/^household$/i, 'grey'],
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

const MONTHS: Record<string, string> = {
  january: '01', february: '02', march: '03', april: '04',
  may: '05', june: '06', july: '07', august: '08',
  september: '09', october: '10', november: '11', december: '12',
  jan: '01', feb: '02', mar: '03', apr: '04',
  jun: '06', jul: '07', aug: '08',
  sep: '09', oct: '10', nov: '11', dec: '12',
};

function parseUkDate(raw: string): string | null {
  const m = raw.match(/(\d{1,2})(?:st|nd|rd|th)?\s+([A-Za-z]+)\s+(\d{4})/i);
  if (m) {
    const moNum = MONTHS[m[2].toLowerCase()];
    if (moNum) return `${m[3]}-${moNum}-${m[1].padStart(2, '0')}`;
  }
  const s = raw.match(/(\d{1,2})\/(\d{1,2})\/(\d{4})/);
  return s ? `${s[3]}-${s[2].padStart(2, '0')}-${s[1].padStart(2, '0')}` : null;
}

const RPC_HEADERS = {
  'Content-Type': 'application/json',
  'Accept': 'application/json, */*',
  'User-Agent': BROWSER_UA,
  'Referer': 'https://www.southtyneside.gov.uk/',
};

function rpcBody(method: string, params: Record<string, string>): string {
  return JSON.stringify({
    jsonrpc: '2.0',
    id: String(Date.now()),
    method,
    params,
  });
}

interface StcCollection { Type?: string; DateString?: string }
interface StcMonth { Collections?: StcCollection[] }

const collectionImpl = jsonApiAdapter({
  gss_code: SOUTH_TYNESIDE_GSS_CODE,

  addressUrl: () => API_URL,
  parseAddresses: () => [],

  collectionUrl: () => API_URL,
  collectionRequestInit: (address) => ({
    method: 'POST',
    headers: RPC_HEADERS,
    body: rpcBody('stc.waste.collections.getDates', {
      addresscode: `${address.uprn}|${address.display}`,
    }),
  }),
  parseCollections: (json): BinCollection[] => {
    const result = (json as { result?: Record<string, unknown> }).result;
    const sorted = result?.['SortedCollections'] as StcMonth[] | undefined;
    if (!Array.isArray(sorted)) return [];

    const out: BinCollection[] = [];
    for (const month of sorted) {
      const items = month['Collections'];
      if (!Array.isArray(items)) continue;
      for (const item of items) {
        const rawType = String(item['Type'] ?? '');
        const iso = parseUkDate(String(item['DateString'] ?? ''));
        if (!iso) continue;

        const bin_type = inferBinType(rawType);
        out.push({
          bin_type,
          date: iso,
          colour: inferColour(rawType),
          frequency: bin_type === 'food' ? 'weekly' : 'fortnightly',
          dateSource: 'council',
          notes: rawType || undefined,
        });
      }
    }
    return dedupeCollections(out);
  },
});

async function tryAddressLookup(postcode: string): Promise<BinAddress[] | null> {
  const res = await fetch(API_URL, {
    method: 'POST',
    headers: RPC_HEADERS,
    body: rpcBody('stc.common.snippets.getAddressList', {
      postcode: postcode.replace(/\s+/g, ''),
      localonly: 'true',
    }),
  }).catch(() => null);
  if (!res || !res.ok) return null;

  let json: Record<string, unknown>;
  try { json = (await res.json()) as Record<string, unknown>; } catch { return null; }

  const result = json['result'] as Record<string, unknown> | undefined;
  const list = result?.['ReturnedList'] as Array<Record<string, unknown>> | undefined;
  if (!Array.isArray(list)) return [];

  const normPc = postcode.replace(/\s+/, ' ');
  return list
    .filter(item => item['UPRN'])
    .map(item => ({
      uprn: String(item['UPRN']),
      display: String(item['Address'] ?? item['UPRN']),
      postcode: normPc,
    }));
}

export const southTynesideAdapter: BinAdapter = {
  async lookupAddresses(postcode: string): Promise<BinAddress[]> {
    const pc = postcode.trim().toUpperCase();
    const list = await tryAddressLookup(pc);
    if (list === null) {
      return [{
        uprn: '',
        display: `${pc.replace(/\s+/, ' ')} — enter your UPRN (find at https://uprn.uk)`,
        postcode: pc.replace(/\s+/, ' '),
      }];
    }
    return list;
  },
  async getCollections(address: BinAddress): Promise<BinCollection[]> {
    if (!address.uprn || address.uprn.trim() === '') return [];
    return collectionImpl.getCollections(address);
  },
};
