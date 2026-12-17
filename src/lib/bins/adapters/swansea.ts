/**
 * City and County of Swansea bin day adapter.
 * GSS: W06000011
 *
 * ASP.NET WebForms search tool on www1.swansea.gov.uk/recyclingsearch/.
 * The "session" is the form's __VIEWSTATE + __VIEWSTATEGENERATOR +
 * __EVENTVALIDATION trio — sessionFlowAdapter pre-fetches them and the
 * adapter POSTs the search with those values + the postcode.
 *
 * No individual UPRN exposed — one address per full postcode. We use
 * the normalised postcode itself as the BinAddress.uprn.
 *
 * Collection dates are encoded by background-colour on calendar table
 * cells: ForestGreen = recycling (green bin), MediumVioletRed = general
 * (pink refuse bag).
 */

import type { BinAdapter } from './base';
import type { BinAddress, BinCollection } from '../types';
import { sessionFlowAdapter } from '../factories/session-flow';

const GSS_CODE = 'W06000011';
const BASE_URL = 'https://www1.swansea.gov.uk/recyclingsearch/';

interface SwanseaSession {
  viewstate: string;
  viewstateGenerator: string;
  eventValidation: string;
}

async function acquireSession(): Promise<SwanseaSession | null> {
  const res = await fetch(BASE_URL, { headers: { 'Accept': 'text/html' } }).catch(() => null);
  if (!res || !res.ok) return null;

  const html = await res.text().catch(() => '');
  const vs = html.match(/id="__VIEWSTATE"[^>]*value="([^"]+)"/)?.[1];
  const vsg = html.match(/id="__VIEWSTATEGENERATOR"[^>]*value="([^"]+)"/)?.[1];
  const ev = html.match(/id="__EVENTVALIDATION"[^>]*value="([^"]+)"/)?.[1];
  if (!vs || !vsg || !ev) return null;

  return { viewstate: vs, viewstateGenerator: vsg, eventValidation: ev };
}

function searchBody(session: SwanseaSession, postcode: string): string {
  return new URLSearchParams({
    __VIEWSTATE: session.viewstate,
    __VIEWSTATEGENERATOR: session.viewstateGenerator,
    __VIEWSTATEENCRYPTED: '',
    __EVENTVALIDATION: session.eventValidation,
    txtRoadName: '',
    txtPostCode: postcode,
    btnSearch: 'Search',
  }).toString();
}

const MONTHS: Record<string, string> = {
  january: '01', february: '02', march: '03', april: '04',
  may: '05', june: '06', july: '07', august: '08',
  september: '09', october: '10', november: '11', december: '12',
};

const COLOUR_MAP: Record<string, { bin_type: BinCollection['bin_type']; colour: string }> = {
  ForestGreen: { bin_type: 'recycling', colour: 'green' },
  MediumVioletRed: { bin_type: 'general', colour: 'pink' },
};

function parseMonthYear(text: string): { month: string; year: string } | null {
  const m = text.trim().match(/^([A-Za-z]+)\s+(\d{4})$/);
  if (!m) return null;
  const month = MONTHS[m[1].toLowerCase()];
  return month ? { month, year: m[2] } : null;
}

function extractAddress(html: string): string | null {
  const m = html.match(/id="lblAddress"[^>]*>([^<]+)</);
  if (!m) return null;
  const text = m[1].trim();
  return /No matching location/i.test(text) ? null : text;
}

function parseCollectionCells(html: string): BinCollection[] {
  const out: BinCollection[] = [];
  const calBoundaries: number[] = [];
  const calRe = /<table id="Calendar\d+"[^>]*title="Calendar"/g;
  let bm: RegExpExecArray | null;
  while ((bm = calRe.exec(html)) !== null) calBoundaries.push(bm.index);

  for (let i = 0; i < calBoundaries.length; i++) {
    const start = calBoundaries[i];
    const end = i + 1 < calBoundaries.length ? calBoundaries[i + 1] : html.length;
    const section = html.slice(start, end);

    const headerM = section.match(/width:70%;">([^<]+)<\/td>/);
    if (!headerM) continue;
    const my = parseMonthYear(headerM[1]);
    if (!my) continue;

    const cellRe = /background-color:(ForestGreen|MediumVioletRed)[^>]*>(\d{1,2})<\/td>/g;
    let cm: RegExpExecArray | null;
    while ((cm = cellRe.exec(section)) !== null) {
      const mapping = COLOUR_MAP[cm[1]];
      if (!mapping) continue;
      out.push({
        bin_type: mapping.bin_type,
        date: `${my.year}-${my.month}-${cm[2].padStart(2, '0')}`,
        colour: mapping.colour,
        frequency: 'fortnightly',
      });
    }
  }
  return out;
}

const sessionImpl = sessionFlowAdapter<SwanseaSession>({
  gss_code: GSS_CODE,
  acquireSession,

  addressUrl: () => BASE_URL,
  addressRequestInit: (postcode, session) => ({
    method: 'POST',
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded',
      'Referer': BASE_URL,
    },
    body: searchBody(session, postcode),
  }),
  parseAddresses: (html, postcode): BinAddress[] => {
    const address = extractAddress(html);
    if (!address) return [];
    return [{ uprn: postcode, display: address, postcode }];
  },

  collectionUrl: () => BASE_URL,
  collectionRequestInit: (address, session) => ({
    method: 'POST',
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded',
      'Referer': BASE_URL,
    },
    body: searchBody(session, address.postcode),
  }),
  parseCollections: (html) => parseCollectionCells(html),

  dedupe: true,
});

export const swanseaAdapter: BinAdapter = sessionImpl;

export { GSS_CODE as SWANSEA_GSS_CODE };
