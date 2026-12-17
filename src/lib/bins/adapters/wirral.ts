/**
 * Wirral Metropolitan Borough Council bin day adapter.
 * GSS: E08000015
 *
 * ASP.NET WebForms 3-step flow on ww3.wirral.gov.uk/bincal/ (same shape
 * as Sunderland/Solihull). Uses sessionFlowAdapter: acquireSession does
 * the initial GET, factory POSTs the postcode, parseCollections does
 * the nested POST with UPRN selection.
 *
 * Form field names: ctl00$MainContent$Postcode + LookupPostcode (search),
 *                   ctl00$MainContent$addressDropDown + FindRounds.
 *
 * Output is in <span id="MainContent_ConsoleLabel"> with .binRow divs
 * each containing <h2>bin name</h2> + <strong>date</strong>.
 */

import type { BinAdapter } from './base';
import type { BinAddress, BinCollection } from '../types';
import { sessionFlowAdapter } from '../factories/session-flow';
import { dedupeCollections } from '../parsing';

export const WIRRAL_GSS_CODE = 'E08000015';

const BINCAL_URL = 'https://ww3.wirral.gov.uk/bincal/';

interface WirralSession {
  viewState: string;
  viewStateGenerator: string;
  eventValidation: string;
}

function extractState(html: string): WirralSession | null {
  const get = (name: string) =>
    html.match(new RegExp(`name="${name}" id="${name}" value="([^"]*)"`, 'i'))?.[1] ??
    html.match(new RegExp(`id="${name}" [^>]*value="([^"]*)"`, 'i'))?.[1] ??
    html.match(new RegExp(`name="${name}"[^>]*value="([^"]*)"`, 'i'))?.[1] ?? '';
  const viewState = get('__VIEWSTATE');
  if (!viewState) return null;
  return {
    viewState,
    viewStateGenerator: get('__VIEWSTATEGENERATOR'),
    eventValidation: get('__EVENTVALIDATION'),
  };
}

async function acquireSession(): Promise<WirralSession | null> {
  const res = await fetch(BINCAL_URL, { headers: { 'Accept': 'text/html' } }).catch(() => null);
  if (!res || !res.ok) return null;
  return extractState(await res.text().catch(() => ''));
}

function postcodeBody(session: WirralSession, postcode: string): string {
  return new URLSearchParams({
    '__VIEWSTATE': session.viewState,
    '__VIEWSTATEGENERATOR': session.viewStateGenerator,
    '__EVENTVALIDATION': session.eventValidation,
    'ctl00$MainContent$Postcode': postcode,
    'ctl00$MainContent$LookupPostcode': 'Go',
  }).toString();
}

function uprnBody(state: WirralSession, postcode: string, uprn: string): string {
  return new URLSearchParams({
    '__VIEWSTATE': state.viewState,
    '__VIEWSTATEGENERATOR': state.viewStateGenerator,
    '__EVENTVALIDATION': state.eventValidation,
    'ctl00$MainContent$Postcode': postcode,
    'ctl00$MainContent$addressDropDown': uprn,
    'ctl00$MainContent$FindRounds': 'Find bin collections',
  }).toString();
}

const BIN_TYPE_PATTERNS: ReadonlyArray<readonly [RegExp, BinCollection['bin_type']]> = [
  [/recycl/i, 'recycling'],
  [/garden|brown/i, 'garden'],
  [/food/i, 'food'],
  [/glass/i, 'glass'],
  [/clinical|medical/i, 'clinical'],
  [/grey|gray|general|refuse|rubbish|residual|non.recycl|green\s+bin/i, 'general'],
];

function inferBinType(text: string): BinCollection['bin_type'] {
  for (const [re, t] of BIN_TYPE_PATTERNS) if (re.test(text)) return t;
  return 'other';
}

function inferColour(text: string): string {
  if (/black/i.test(text)) return 'black';
  if (/blue/i.test(text)) return 'blue';
  if (/green/i.test(text)) return 'green';
  if (/brown/i.test(text)) return 'brown';
  if (/grey|gray/i.test(text)) return 'grey';
  return 'unknown';
}

const MONTHS: Record<string, string> = {
  january: '01', february: '02', march: '03', april: '04',
  may: '05', june: '06', july: '07', august: '08',
  september: '09', october: '10', november: '11', december: '12',
};

function parseDate(raw: string): string | null {
  const m = raw.match(/(\d{1,2})(?:st|nd|rd|th)?\s+([A-Za-z]+)\s+(\d{4})/i);
  if (!m) return null;
  const moNum = MONTHS[m[2].toLowerCase()];
  return moNum ? `${m[3]}-${moNum}-${m[1].padStart(2, '0')}` : null;
}

function parseWirralHtml(html: string): BinCollection[] {
  const consoleLabelMatch = html.match(/id="MainContent_ConsoleLabel"[^>]*>([\s\S]*?)<\/span>/i);
  const content = consoleLabelMatch ? consoleLabelMatch[1] : html;

  const out: BinCollection[] = [];
  const divRe = /<div[^>]*class="[^"]*binRow[^"]*"[^>]*>([\s\S]*?)(?=<div[^>]*class="[^"]*binRow|$)/gi;
  let dm: RegExpExecArray | null;
  while ((dm = divRe.exec(content)) !== null) {
    const block = dm[1];
    const h2Match = block.match(/<h2[^>]*>([\s\S]*?)<\/h2>/i);
    const rawType = h2Match ? h2Match[1].replace(/<[^>]+>/g, '').trim() : '';
    if (!rawType) continue;
    const strongMatch = block.match(/<strong[^>]*>([\s\S]*?)<\/strong>/i);
    const dateText = strongMatch ? strongMatch[1].replace(/<[^>]+>/g, '').trim() : '';
    const iso = parseDate(dateText);
    if (!iso) continue;
    out.push({
      bin_type: inferBinType(rawType),
      date: iso,
      colour: inferColour(rawType),
      frequency: 'fortnightly',
      notes: rawType,
    });
  }
  return dedupeCollections(out);
}

const sessionImpl = sessionFlowAdapter<WirralSession>({
  gss_code: WIRRAL_GSS_CODE,
  acquireSession,

  addressUrl: () => BINCAL_URL,
  addressRequestInit: (postcode, session) => ({
    method: 'POST',
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded',
      'Origin': 'https://ww3.wirral.gov.uk',
      'Referer': BINCAL_URL,
    },
    body: postcodeBody(session, postcode),
  }),
  parseAddresses: (html, postcode): BinAddress[] => {
    const out: BinAddress[] = [];
    const selectMatch = html.match(/id="MainContent_addressDropDown"[^>]*>([\s\S]*?)<\/select>/i);
    if (!selectMatch) return [];

    const optRe = /<option[^>]+value="([^"]*)"[^>]*>([\s\S]*?)<\/option>/gi;
    let m: RegExpExecArray | null;
    while ((m = optRe.exec(selectMatch[1])) !== null) {
      const value = m[1].trim();
      const display = m[2].replace(/<[^>]+>/g, '').trim();
      if (!value || value === '0') continue;
      out.push({ uprn: value, display, postcode });
    }
    return out;
  },

  collectionUrl: () => BINCAL_URL,
  collectionRequestInit: (address, session) => ({
    method: 'POST',
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded',
      'Origin': 'https://ww3.wirral.gov.uk',
      'Referer': BINCAL_URL,
    },
    body: postcodeBody(session, address.postcode),
  }),
  parseCollections: async (html1, address): Promise<BinCollection[]> => {
    // html1 is the step-2 response with state2 + addresses. Extract state2
    // and POST the UPRN selection (step 3).
    const state2 = extractState(html1);
    if (!state2) return [];

    const res = await fetch(BINCAL_URL, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
        'Origin': 'https://ww3.wirral.gov.uk',
        'Referer': BINCAL_URL,
      },
      body: uprnBody(state2, address.postcode, address.uprn),
    }).catch(() => null);
    if (!res || !res.ok) return [];
    const html3 = await res.text().catch(() => '');
    return parseWirralHtml(html3);
  },

  dedupe: false,
});

export const wirralAdapter: BinAdapter = sessionImpl;
