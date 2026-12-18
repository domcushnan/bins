/**
 * West Berkshire Council bin day adapter.
 * GSS: E06000037
 *
 * GOSS iCM ajaxlibrary JSON-RPC over JSONP. Both calls go to the same URL
 * with different jsonrpc.method values; the response is wrapped in
 * cb_{ts}({...}) which we strip before JSON.parse via unwrapResponse.
 *
 *   Address: method=location.westberks.echoPostcodeFinderFILTERED
 *            params: { provider:"", postcode }
 *            → [{udprn, line1, postcode}].
 *   Collection: method=goss.echo.westberks.forms.getNextRubbishRecyclingFoodCollectionDate3wkly
 *               params: { uprn }
 *               → { nextRubbishDateText, nextRecyclingDateText, … }.
 */

import type { BinAddress, BinCollection } from '../types';
import { londonDateKey } from '../collection-time';
import { parseUkDate } from '../parsing';
import { jsonApiAdapter } from '../factories/json-api';

export const GSS_CODE = 'E06000037';

const AJAXLIBRARY_URL = 'https://www.westberks.gov.uk/apiserver/ajaxlibrary/';
const ADDRESS_METHOD = 'location.westberks.echoPostcodeFinderFILTERED';
const SCHEDULE_METHOD =
  'goss.echo.westberks.forms.getNextRubbishRecyclingFoodCollectionDate3wkly';

const BROWSER_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 ' +
  '(KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36';

const HEADERS = {
  'User-Agent': BROWSER_UA,
  'Referer': 'https://www.westberks.gov.uk/binday',
};

function rpcUrl(method: string, params: Record<string, string>): string {
  const id = Math.floor(Math.random() * 1e8);
  const ts = Date.now();
  const jsonrpc = JSON.stringify({ id, method, params });
  return `${AJAXLIBRARY_URL}?jsonrpc=${encodeURIComponent(jsonrpc)}&callback=cb_${ts}&_=${ts}`;
}

interface WbAddress { udprn: string; line1: string; postcode: string }

interface WbSchedule {
  nextRubbishDateText?: string;
  nextRubbishDateSubText?: string;
  rubbishscheduleDescription?: string;
  nextRecyclingDateText?: string;
  nextRecyclingDateSubText?: string;
  recyclingscheduleDescription?: string;
  nextFoodWasteDateText?: string;
  nextFoodWasteDateSubText?: string;
  foodscheduleDescription?: string;
}

export function parseDateText(text: string, subText?: string, now=new Date()): string | null {
  const today=londonDateKey(now);
  if(text.trim().toLowerCase()==='today') return today;
  const match=(subText?.trim()||text).match(/\b\d{1,2}(?:st|nd|rd|th)?\s+[A-Za-z]+(?:\s+\d{4})?\b/i);
  const date=match && parseUkDate(match[0],now);
  return date && date>=today && Date.parse(date)-Date.parse(today)<=60*86400000 ? date : null;
}

export function inferFrequency(desc: string): BinCollection['frequency'] {
  if (/every (?:3(?:rd)?|three|third) week|(?:3|three)[ -]weekly/i.test(desc)) return 'three-weekly';
  if (/every (?:other|2(?:nd)?|two|second) week|fortnightly|(?:2|two)[ -]weekly/i.test(desc)) return 'fortnightly';
  if (/every (?:1 )?week\b|\bweekly\b/i.test(desc)) return 'weekly';
  return 'unknown';
}

const addressImpl = jsonApiAdapter({
  gss_code: GSS_CODE,

  addressUrl: (postcode) => rpcUrl(ADDRESS_METHOD, { provider: '', postcode }),
  addressRequestInit: () => ({ headers: HEADERS }),
  parseAddresses: (json, postcode): BinAddress[] => {
    const data = json as { result?: WbAddress[] };
    const results = data.result;
    if (!Array.isArray(results)) return [];
    return results
      .filter(r => r.udprn && r.line1)
      .map(r => ({
        uprn: r.udprn,
        display: r.line1.trim(),
        postcode,
      }));
  },

  collectionUrl: (address) => rpcUrl(SCHEDULE_METHOD, { uprn: address.uprn }),
  collectionRequestInit: () => ({ headers: HEADERS }),
  parseCollections: (json): BinCollection[] => {
    const schedule = (json as { result?: WbSchedule }).result;
    if (!schedule || typeof schedule !== 'object') return [];

    const out: BinCollection[] = [];
    const seen = new Set<string>();
    const add = (
      date: string | null,
      bin_type: BinCollection['bin_type'],
      colour: string,
      desc: string,
    ) => {
      if (!date) return;
      const key = `${date}:${bin_type}`;
      if (seen.has(key)) return;
      seen.add(key);
      out.push({ bin_type, date, colour, frequency: inferFrequency(desc) });
    };

    add(
      parseDateText(schedule.nextRubbishDateText ?? '', schedule.nextRubbishDateSubText),
      'general', 'black', schedule.rubbishscheduleDescription ?? '',
    );
    add(
      parseDateText(schedule.nextRecyclingDateText ?? '', schedule.nextRecyclingDateSubText),
      'recycling', 'green', schedule.recyclingscheduleDescription ?? '',
    );
    add(
      parseDateText(schedule.nextFoodWasteDateText ?? '', schedule.nextFoodWasteDateSubText),
      'food', 'brown', schedule.foodscheduleDescription ?? '',
    );

    return out;
  },

  // Strip JSONP wrapper: cb_12345({...})
  unwrapResponse: (text) => {
    const m = text.match(/^[^(]+\(([\s\S]+)\)\s*;?\s*$/);
    return m ? m[1] : text;
  },
});

export const westBerkshireAdapter = addressImpl;

export { GSS_CODE as WEST_BERKSHIRE_GSS_CODE };
