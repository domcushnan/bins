/**
 * Sunderland City Council bin day adapter.
 * GSS: E08000024
 *
 * ASP.NET WebForms 3-step flow on webapps.sunderland.gov.uk.
 * Uses sessionFlowAdapter — acquireSession does the initial GET to get
 * the first ViewState bag. The factory POSTs the postcode (step 2) and
 * gives the response to parseAddresses / parseCollections, which extract
 * the *updated* ViewState bag and continue with the next POST.
 *
 * For getCollections, parseCollections does an additional nested POST
 * with the chosen address (step 3) — supported because parseCollections
 * is async.
 */

import type { BinAdapter } from './base';
import type { BinAddress, BinCollection } from '../types';
import { sessionFlowAdapter } from '../factories/session-flow';
import { parseUkDate } from '../parsing';

export const SUNDERLAND_GSS_CODE = 'E08000024';

const FORM_URL =
  'https://webapps.sunderland.gov.uk/WEBAPPS/WSS/Sunderland_Portal/Forms/bindaychecker.aspx';

interface SunderlandSession {
  viewState: string;
  viewStateGenerator: string;
  eventValidation: string;
}

function extractFormState(html: string): SunderlandSession | null {
  const vs = html.match(/(?:id|name)="__VIEWSTATE"\s+value="([^"]*)"/)?.[1];
  const vsg = html.match(/(?:id|name)="__VIEWSTATEGENERATOR"\s+value="([^"]*)"/)?.[1];
  const ev = html.match(/(?:id|name)="__EVENTVALIDATION"\s+value="([^"]*)"/)?.[1];
  if (vs == null || vsg == null || ev == null) return null;
  return { viewState: vs, viewStateGenerator: vsg, eventValidation: ev };
}

async function acquireSession(): Promise<SunderlandSession | null> {
  const res = await fetch(FORM_URL, { headers: { 'Accept': 'text/html' } }).catch(() => null);
  if (!res || !res.ok) return null;
  return extractFormState(await res.text().catch(() => ''));
}

function postcodeBody(state: SunderlandSession, postcode: string): string {
  return new URLSearchParams({
    __VIEWSTATE: state.viewState,
    __VIEWSTATEGENERATOR: state.viewStateGenerator,
    __EVENTVALIDATION: state.eventValidation,
    'ctl00$ContentPlaceHolder1$tbPostCode$controltext': postcode,
    'ctl00$ContentPlaceHolder1$btnLLPG': 'Find address',
    '__EVENTTARGET': '',
    '__EVENTARGUMENT': '',
  }).toString();
}

function addressBody(state: SunderlandSession, postcode: string, uprn: string): string {
  return new URLSearchParams({
    __VIEWSTATE: state.viewState,
    __VIEWSTATEGENERATOR: state.viewStateGenerator,
    __EVENTVALIDATION: state.eventValidation,
    'ctl00$ContentPlaceHolder1$tbPostCode$controltext': postcode,
    'ctl00$ContentPlaceHolder1$ddlAddresses': uprn,
    '__EVENTTARGET': 'ctl00$ContentPlaceHolder1$ddlAddresses',
    '__EVENTARGUMENT': '',
  }).toString();
}

const LABEL_MAP: ReadonlyArray<{ id: string; bin_type: BinCollection['bin_type']; colour: string }> = [
  { id: 'ContentPlaceHolder1_LabelHouse',   bin_type: 'general',   colour: 'black' },
  { id: 'ContentPlaceHolder1_LabelRecycle', bin_type: 'recycling', colour: 'blue' },
  { id: 'ContentPlaceHolder1_LabelGarden',  bin_type: 'garden',    colour: 'green' },
  { id: 'ContentPlaceHolder1_LabelFood',    bin_type: 'food',      colour: 'brown' },
];

function parseCollectionLabels(html: string): BinCollection[] {
  const out: BinCollection[] = [];
  for (const { id, bin_type, colour } of LABEL_MAP) {
    const re = new RegExp(`id="${id}"[^>]*>([\\s\\S]*?)<\\/span>`, 'i');
    const m = html.match(re);
    if (!m) continue;
    const text = m[1].replace(/<[^>]+>/g, '').trim();
    const dateRe = /(\d{1,2}(?:st|nd|rd|th)?\s+[A-Za-z]+\s+\d{4})/gi;
    let dm: RegExpExecArray | null;
    while ((dm = dateRe.exec(text)) !== null) {
      const iso = parseUkDate(dm[1]);
      if (iso) {
        out.push({
          bin_type,
          date: iso,
          colour,
          frequency: bin_type === 'food' ? 'weekly' : 'fortnightly',
        });
      }
    }
  }
  return out;
}

const sessionImpl = sessionFlowAdapter<SunderlandSession>({
  gss_code: SUNDERLAND_GSS_CODE,
  acquireSession,

  // Step 2: POST postcode (using state1 from acquireSession).
  addressUrl: () => FORM_URL,
  addressRequestInit: (postcode, session) => ({
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded', 'Referer': FORM_URL },
    body: postcodeBody(session, postcode),
  }),
  parseAddresses: (html, postcode): BinAddress[] => {
    const dropdownMatch = html.match(
      /id="ContentPlaceHolder1_ddlAddresses"[^>]*>([\s\S]*?)<\/select>/i,
    );
    if (!dropdownMatch) return [];
    const out: BinAddress[] = [];
    const optRe = /<option\s+value="([^"]+)"[^>]*>([\s\S]*?)<\/option>/gi;
    let m: RegExpExecArray | null;
    while ((m = optRe.exec(dropdownMatch[1])) !== null) {
      const value = m[1].trim();
      const display = m[2].replace(/<[^>]+>/g, '').trim();
      if (!value || /please select|select.*address/i.test(display)) continue;
      out.push({ uprn: value, display, postcode });
    }
    return out;
  },

  // Step 2 again: POST postcode. parseCollections then does Step 3 itself.
  collectionUrl: () => FORM_URL,
  collectionRequestInit: (address, session) => ({
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded', 'Referer': FORM_URL },
    body: postcodeBody(session, address.postcode),
  }),
  parseCollections: async (html2, address): Promise<BinCollection[]> => {
    // Step 3: extract updated state from html2, then POST the address selection.
    const state2 = extractFormState(html2);
    if (!state2) return [];

    const res = await fetch(FORM_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', 'Referer': FORM_URL },
      body: addressBody(state2, address.postcode, address.uprn),
    }).catch(() => null);
    if (!res || !res.ok) return [];

    const html3 = await res.text().catch(() => '');
    return parseCollectionLabels(html3);
  },

  dedupe: true,
});

export const sunderlandAdapter: BinAdapter = sessionImpl;
