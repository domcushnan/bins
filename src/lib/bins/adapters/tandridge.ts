/**
 * Tandridge District Council bin day adapter.
 * GSS: E07000215
 *
 * Tandridge's "Check my bin day" form runs on the council's own web services
 * host (tdcws01.tandridge.gov.uk), which answers plain requests:
 *
 *   1. POST {WS}/WebServices/wsLLPGSearch2018/LLPGQuery_v2_3.asmx
 *        SOAP 1.2 SearchByAllAddressDetails { SearchPostCode }
 *        → <LLPGRecord> elements with <UPRN> and <TextAddress><Line>…
 *   2. POST {WS}/TDCMiddleware/RESTAPI/WhiteSpaceAPI/GetCompleteRecordByUPRN
 *        JSON { "UPRN": "<uprn>" }
 *        → { SuccessFlag, lstCollections: [ { Service, Date: "DD/MM/YYYY 00:00:00" } ] }
 *      lstCollections holds recent and upcoming rounds; past ones are dropped.
 *
 * Both calls only read; nothing is submitted.
 */

import type { BinAdapter } from './base';
import type { BinAddress, BinCollection } from '../types';
import {
  assertNotBlocked,
  dedupeCollections,
  inferBinType,
  normalisePostcode,
  parseUkDate,
  safeFetch,
} from '../parsing';
import { londonToday } from './_localgov-strict';

const GSS_CODE = 'E07000215';
const WS = 'https://tdcws01.tandridge.gov.uk/TDCWebAppsPublic';
const LLPG_URL = `${WS}/WebServices/wsLLPGSearch2018/LLPGQuery_v2_3.asmx?op=SearchByAllAddressDetails`;
const RECORD_URL = `${WS}/TDCMiddleware/RESTAPI/WhiteSpaceAPI/GetCompleteRecordByUPRN`;
const TAG = 'Tandridge';

function xmlEscape(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function xmlDecode(s: string): string {
  return s
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;|&#39;/g, "'")
    .replace(/&amp;/g, '&');
}

export function llpgSearchEnvelope(postcode: string): string {
  const empty = [
    'SearchAddress', 'SearchTownName', 'SearchLocalityName',
  ].map(t => `<${t}></${t}>`).join('');
  const after = [
    'SearchReference', 'SearchXPos', 'SearchYPos', 'SearchDistance', 'ReturnMaxRecords',
    'MustHaveRefType', 'ShowXrefTypes', 'sUseDate',
  ].map(t => `<${t}></${t}>`).join('');
  const tail = [
    'sPrimaryClassifications', 'sSecondaryClassifications', 'sTertiaryClassifications',
    'ShowNonAddressable', 'AllowSearchOrganisations',
  ].map(t => `<${t}></${t}>`).join('');
  return (
    '<?xml version="1.0" encoding="utf-8"?>' +
    '<soap12:Envelope xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" ' +
    'xmlns:xsd="http://www.w3.org/2001/XMLSchema" xmlns:soap12="http://www.w3.org/2003/05/soap-envelope">' +
    '<soap12:Body><SearchByAllAddressDetails xmlns="http://www.tandridge.gov.uk/Webservices/">' +
    empty +
    `<SearchPostCode>${xmlEscape(postcode)}</SearchPostCode>` +
    after +
    '<sSearchAlternatives>1,3,6</sSearchAlternatives>' +
    tail +
    '</SearchByAllAddressDetails></soap12:Body></soap12:Envelope>'
  );
}

/** Read UPRN + address lines from the LLPG SOAP response. */
export function parseTandridgeAddresses(xml: string, postcode: string): BinAddress[] {
  if (!/SearchByAllAddressDetailsResponse/.test(xml)) {
    throw new Error(`${TAG}: unexpected address response`);
  }
  const out: BinAddress[] = [];
  const seen = new Set<string>();
  for (const rec of xml.matchAll(/<LLPGRecord>([\s\S]*?)<\/LLPGRecord>/g)) {
    const body = rec[1];
    const uprn = /<UPRN>\s*(\d+)\s*<\/UPRN>/.exec(body)?.[1];
    if (!uprn || seen.has(uprn)) continue;
    const text = /<TextAddress>([\s\S]*?)<\/TextAddress>/.exec(body)?.[1] ?? '';
    const lines = [...text.matchAll(/<Line>([\s\S]*?)<\/Line>/g)]
      .map(l => xmlDecode(l[1]).replace(/\s+/g, ' ').trim())
      .filter(Boolean);
    const pc = xmlDecode(/<PostCode>([^<]*)<\/PostCode>/.exec(text)?.[1] ?? '').trim();
    if (!lines.length) continue;
    seen.add(uprn);
    out.push({
      uprn,
      display: [...lines, pc].filter(Boolean).join(', '),
      postcode: pc || postcode,
    });
  }
  return out;
}

export interface TandridgeRecord {
  SuccessFlag?: boolean;
  ErrorCode?: number;
  ErrorDescription?: string;
  lstCollections?: Array<{ Service?: string; Date?: string }> | null;
}

function binTypeFor(service: string): BinCollection['bin_type'] {
  if (/domestic|refuse|rubbish/i.test(service)) return 'general';
  if (/electric|textile/i.test(service)) return 'other';
  return inferBinType(service);
}

function noteFor(service: string): string {
  const s = service.replace(/\s+/g, ' ').trim().replace(/\s*Collection Service$/i, '');
  return /^domestic waste$/i.test(s) ? 'Rubbish' : s;
}

export function parseTandridgeRecord(body: TandridgeRecord, now: Date = new Date()): BinCollection[] {
  if (body && typeof body === 'object' && body.SuccessFlag === false &&
      (body.ErrorCode === 6 || /no results/i.test(body.ErrorDescription ?? ''))) {
    return []; // no rounds assigned to this property
  }
  if (!body || typeof body !== 'object' || body.SuccessFlag !== true) {
    throw new Error(`${TAG}: collection lookup did not succeed`);
  }
  const today = londonToday(now);
  const out: BinCollection[] = [];
  for (const c of body.lstCollections ?? []) {
    const service = (c.Service ?? '').trim();
    const date = parseUkDate((c.Date ?? '').split(' ')[0], now);
    if (!service || !date || date < today) continue;
    out.push({
      bin_type: binTypeFor(service),
      date,
      colour: 'unknown',
      frequency: 'unknown',
      notes: noteFor(service),
    });
  }
  return dedupeCollections(out).sort((a, b) => a.date.localeCompare(b.date));
}

export const tandridgeAdapter: BinAdapter = {
  async lookupAddresses(rawPostcode: string): Promise<BinAddress[]> {
    const postcode = normalisePostcode(rawPostcode);
    const res = await safeFetch(LLPG_URL, {
      tag: TAG,
      method: 'POST',
      headers: { 'Content-Type': 'application/soap+xml; charset=utf-8', Accept: 'text/xml' },
      body: llpgSearchEnvelope(postcode),
    });
    const text = res ? await res.text() : null;
    assertNotBlocked(res, text, TAG);
    if (!res!.ok) throw new Error(`${TAG}: address search HTTP ${res!.status}`);
    return parseTandridgeAddresses(text ?? '', postcode);
  },

  async getCollections(address: BinAddress): Promise<BinCollection[]> {
    const uprn = String(address.uprn).trim();
    if (!/^\d+$/.test(uprn)) throw new Error(`${TAG}: invalid UPRN`);
    const res = await safeFetch(RECORD_URL, {
      tag: TAG,
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({ UPRN: uprn }),
      timeoutMs: 30_000,
    });
    if (!res) throw new Error(`${TAG}: collection service did not answer`);
    if (!res.ok) throw new Error(`${TAG}: collection service HTTP ${res.status}`);
    let body: TandridgeRecord;
    try {
      body = (await res.json()) as TandridgeRecord;
    } catch {
      throw new Error(`${TAG}: collection response was not JSON`);
    }
    return parseTandridgeRecord(body);
  },
};

export { GSS_CODE as TANDRIDGE_GSS_CODE };
