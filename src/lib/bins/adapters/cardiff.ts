/**
 * Cardiff City Council (Cyngor Caerdydd) bin day adapter.
 * GSS: W06000015
 *
 *   Address: GET iShare gazetteer (no auth).
 *   Collection: SOAP /AuthenticationWebService.asmx?op=GetJWT → Bearer token,
 *               then POST /WasteManagement/api/WasteCollection with the token.
 *
 * Hybrid: htmlScrapeAdapter for the auth-free address lookup (parsed as JSON),
 * sessionFlowAdapter for the JWT-gated collection lookup. Avoids the wasted
 * SOAP call that a single sessionFlowAdapter wiring would do on every
 * lookupAddresses.
 */

import type { BinAdapter } from './base';
import type { BinAddress, BinCollection } from '../types';
import { htmlScrapeAdapter } from '../factories/html-scrape';
import { sessionFlowAdapter } from '../factories/session-flow';

const GSS_CODE = 'W06000015';

const GAZETTEER_URL = 'https://ishare.cardiff.gov.uk/getdata.aspx';
const AUTH_URL = 'https://authwebservice.cardiff.gov.uk/AuthenticationWebService.asmx?op=GetJWT';
const WASTE_URL = 'https://api.cardiff.gov.uk/WasteManagement/api/WasteCollection';

const BROWSER_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 ' +
  '(KHTML, like Gecko) Chrome/134.0.0.0 Safari/537.36';

interface IShareRow { 0: string; 2: string; 7: string }

interface WasteBin { binId: string; type: string }
interface CollectionWeek { date: string; bins: WasteBin[] }

interface CardiffSession { token: string }

const BIN_TYPE_MAP: Record<string, BinCollection['bin_type']> = {
  general: 'general',
  residual: 'general',
  recycling: 'recycling',
  food: 'food',
  garden: 'garden',
  glass: 'glass',
  clinical: 'clinical',
  hygiene: 'other',
};

const COLOUR_MAP: Array<[RegExp, string]> = [
  [/black|residual|general/i, 'black'],
  [/green|garden/i,           'green'],
  [/blue|recycl/i,            'blue'],
  [/brown|food/i,             'brown'],
  [/glass/i,                  'clear'],
  [/red/i,                    'red'],
  [/purple/i,                 'purple'],
  [/yellow/i,                 'yellow'],
  [/hygiene|tiger/i,          'orange'],
];

function inferBinType(type: string): BinCollection['bin_type'] {
  return BIN_TYPE_MAP[type.toLowerCase().trim()] ?? 'other';
}
function inferColour(type: string, binId: string): string {
  const text = `${type} ${binId}`;
  for (const [re, c] of COLOUR_MAP) if (re.test(text)) return c;
  return 'unknown';
}

const SOAP_BODY =
  "<?xml version='1.0' encoding='utf-8'?>" +
  "<soap:Envelope " +
  "xmlns:xsi='http://www.w3.org/2001/XMLSchema-instance' " +
  "xmlns:xsd='http://www.w3.org/2001/XMLSchema' " +
  "xmlns:soap='http://schemas.xmlsoap.org/soap/envelope/'>" +
  "<soap:Body><GetJWT xmlns='http://tempuri.org/' /></soap:Body>" +
  "</soap:Envelope>";

async function acquireCardiffJwt(): Promise<CardiffSession | null> {
  const res = await fetch(AUTH_URL, {
    method: 'POST',
    headers: {
      'Content-Type': 'text/xml; charset=UTF-8',
      'Origin': 'https://www.cardiff.gov.uk',
      'Referer': 'https://www.cardiff.gov.uk/',
      'User-Agent': BROWSER_UA,
    },
    body: SOAP_BODY,
  }).catch(() => null);
  if (!res || !res.ok) return null;

  const xml = await res.text().catch(() => '');
  // Response wraps a JSON object in XML: <GetJWTResult>{"access_token":"…"}</GetJWTResult>
  // The token is always the longest quoted string in the XML.
  const parts = xml.split('"');
  const token = parts.reduce((a, b) => (b.length > a.length ? b : a), '');
  return token && token.length >= 20 ? { token } : null;
}

const addressImpl = htmlScrapeAdapter({
  gss_code: GSS_CODE,

  addressUrl: (postcode) => {
    const params = new URLSearchParams({
      mapsource: 'Cardiff_Live/myhouse',
      location: postcode,
      service: 'LocationSearch',
      RequestType: 'LocationSearch',
      pagesize: '100',
      startnum: '1',
      gettotals: 'false',
    });
    return `${GAZETTEER_URL}?${params}`;
  },
  addressRequestInit: () => ({
    headers: {
      'User-Agent': BROWSER_UA,
      'Referer': 'https://ishare.cardiff.gov.uk/',
      'Accept': 'application/json, */*',
    },
  }),
  parseAddresses: (text, postcode): BinAddress[] => {
    let json: { data?: IShareRow[] };
    try { json = JSON.parse(text); } catch { return []; }
    if (!Array.isArray(json.data)) return [];
    return json.data.map(row => ({
      uprn: String(row[0]),
      display: String(row[7]).replace(/<[^>]+>/g, '').trim(),
      postcode,
    }));
  },

  // collectionUrl is unused; the real lookup runs through sessionImpl.
  collectionUrl: () => GAZETTEER_URL,
  parseCollections: () => [],

  dedupe: false,
});

const sessionImpl = sessionFlowAdapter<CardiffSession>({
  gss_code: GSS_CODE,
  acquireSession: acquireCardiffJwt,

  addressUrl: () => GAZETTEER_URL,
  parseAddresses: () => [],

  collectionUrl: () => WASTE_URL,
  collectionRequestInit: (address, session) => ({
    method: 'POST',
    headers: {
      'Accept': 'application/json, text/javascript, */*; q=0.01',
      'Authorization': `Bearer ${session.token}`,
      'Content-Type': 'application/json; charset=UTF-8',
      'Origin': 'https://www.cardiff.gov.uk',
      'Referer': 'https://www.cardiff.gov.uk/',
      'User-Agent': BROWSER_UA,
    },
    body: JSON.stringify({
      systemReference: 'web',
      language: 'eng',
      uprn: Number(address.uprn),
    }),
  }),
  parseCollections: (text): BinCollection[] => {
    let data: { collectionWeeks?: CollectionWeek[] };
    try { data = JSON.parse(text); } catch { return []; }
    if (!Array.isArray(data.collectionWeeks)) return [];

    const out: BinCollection[] = [];
    const seen = new Set<string>();
    for (const week of data.collectionWeeks) {
      const iso = week.date ? week.date.slice(0, 10) : null;
      if (!iso) continue;
      for (const bin of week.bins) {
        const bin_type = inferBinType(bin.type);
        const colour = inferColour(bin.type, bin.binId);
        const frequency: BinCollection['frequency'] =
          bin_type === 'food' ? 'weekly' : 'fortnightly';

        const key = `${iso}:${bin_type}:${bin.binId ?? ''}`;
        if (seen.has(key)) continue;
        seen.add(key);

        out.push({ bin_type, date: iso, colour, frequency, notes: bin.binId || undefined });
      }
    }
    return out;
  },

  dedupe: false,
});

export const cardiffAdapter: BinAdapter = {
  lookupAddresses: addressImpl.lookupAddresses,
  getCollections: sessionImpl.getCollections,
};

export { GSS_CODE as CARDIFF_GSS_CODE };
