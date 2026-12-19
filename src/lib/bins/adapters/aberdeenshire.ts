/**
 * Aberdeenshire Council bin day adapter.
 * GSS: S12000034
 *
 * ASP.NET antiforgery flow on online.aberdeenshire.gov.uk:
 *   1. GET /Apps/Waste-Collections/ → __RequestVerificationToken + cookies.
 *   2. POST /Apps/Waste-Collections/ with token + PageModel.searchTerms
 *      → HTML with <a href="/Apps/Waste-Collections/Routes/Route/{uprn}">.
 *   3. GET /Apps/Waste-Collections/Routes/Route/{uprn}
 *      → HTML table: date / bin type / frequency per row.
 *
 * Migrated to sessionFlowAdapter; "session" is token + captured cookies.
 */

import {collectionDateKey} from '../collection-time';
import type { BinAdapter } from './base';
import type { BinAddress, BinCollection } from '../types';
import { sessionFlowAdapter } from '../factories/session-flow';

const GSS_CODE = 'S12000034';
const BASE_URL = 'https://online.aberdeenshire.gov.uk';
const COLLECTIONS_PATH = '/Apps/Waste-Collections/';

interface AbsSession {
  token: string;
  cookies: string;
}

async function acquireSession(): Promise<AbsSession | null> {
  const res = await fetch(`${BASE_URL}${COLLECTIONS_PATH}`, {
    headers: { 'Accept': 'text/html', 'Accept-Language': 'en-GB,en;q=0.9' },
  }).catch(() => null);
  if (!res || !res.ok) return null;

  const html = await res.text().catch(() => '');
  const token =
    html.match(/name="__RequestVerificationToken"\s+type="hidden"\s+value="([^"]+)"/)?.[1] ??
    html.match(/__RequestVerificationToken[^>]+value="([^"]+)"/)?.[1];
  if (!token) return null;

  const setCookie = res.headers.get('set-cookie') ?? '';
  const cookies = setCookie
    .split(',').map(c => c.split(';')[0].trim()).filter(Boolean).join('; ');
  return { token, cookies };
}

// Rows combine the rotating wheelie bin with a weekly food collection.
// https://www.aberdeenshire.gov.uk/waste/household-rubbish/rubbish-collection
// Never expand the rotation beyond the dates printed for this property.
export function aberdeenshireDates(html:string):BinCollection[]{
  const out:BinCollection[]=[];
  for(const row of html.matchAll(/<tr\b[^>]*>([\s\S]*?)<\/tr>/gi)){
    const cells=[...row[1].matchAll(/<t[dh]\b[^>]*>([\s\S]*?)<\/t[dh]>/gi)]
      .map(c=>c[1].replace(/<[^>]+>|&nbsp;|&#160;/gi,' ').replace(/\s+/g,' ').trim());
    const text=cells.join(' ');
    const m=text.match(/\b(\d{1,2})\/(\d{1,2})\/(\d{4})\b/);
    if(!m)continue;
    const date=m[3]+'-'+m[2].padStart(2,'0')+'-'+m[1].padStart(2,'0');
    if(collectionDateKey(date)!==date)continue;
    const frequency=/\b(?:3|three)[ -]weekly\b/i.test(text)?'three-weekly':'unknown';
    const add=(bin_type:BinCollection['bin_type'],notes:string)=>out.push({
      date,bin_type,notes,colour:'unknown',dateSource:'council',
      frequency:bin_type==='food'?'weekly':frequency,
    });
    if(/\brefuse\b/i.test(text))add('general','Black lid · General waste');
    else if(/\bblue[ -]lid(?:ded)? bin\b/i.test(text))add('recycling','Blue lid · Paper and card');
    else if(/\borange[ -]lid(?:ded)? bin\b/i.test(text))add('recycling','Orange lid · Plastics, cans, foil and cartons');
    else if(/\brecycling\b/i.test(text))add('recycling','Recycling');
    if(/\bfood waste\b/i.test(text))add('food','Food waste caddy');
  }
  return out;
}

const sessionImpl = sessionFlowAdapter<AbsSession>({
  gss_code: GSS_CODE,
  acquireSession,

  addressUrl: () => `${BASE_URL}${COLLECTIONS_PATH}`,
  addressRequestInit: (postcode, session) => ({
    method: 'POST',
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded',
      'Accept': 'text/html',
      'Cookie': session.cookies,
      'Referer': `${BASE_URL}${COLLECTIONS_PATH}`,
    },
    body: new URLSearchParams({
      '__RequestVerificationToken': session.token,
      'PageModel.searchTerms': postcode,
      'SearchButton': 'Search',
    }).toString(),
  }),
  parseAddresses: (html, postcode): BinAddress[] => {
    const out: BinAddress[] = [];
    const linkRe = /href="\/Apps\/Waste-Collections\/Routes\/Route\/(\d+)"[^>]*>([^<]+)</gi;
    let m: RegExpExecArray | null;
    while ((m = linkRe.exec(html)) !== null) {
      const display = m[2].trim().replace(/\s+/g, ' ');
      if (m[1] && display) out.push({ uprn: m[1], display, postcode });
    }
    return out;
  },

  collectionUrl: (address) =>
    `${BASE_URL}${COLLECTIONS_PATH}Routes/Route/${encodeURIComponent(address.uprn)}`,
  parseCollections: aberdeenshireDates,
  baseHeaders: { 'Accept-Language': 'en-GB,en;q=0.9', 'Referer': `${BASE_URL}${COLLECTIONS_PATH}` },
});

export const aberdeenshireAdapter: BinAdapter = sessionImpl;

export { GSS_CODE as ABERDEENSHIRE_GSS_CODE };
