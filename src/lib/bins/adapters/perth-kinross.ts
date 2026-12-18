import { londonDateKey } from '../collection-time';
import { localLookup } from '../local';
import { firmstepPicker } from './_firmstep-picker';
/**
 * Perth and Kinross Council bin day adapter.
 * GSS: S12000048
 *
 * Granicus AchieveForms apibroker — public postcode picker + sessionFlowAdapter.
 * PKC's auth URI is a double-encoded AchieveForms sandbox URL (not the
 * `/service/{name}` shape the _firmstep helper covers), so the auth call is
 * inlined here; the runLookup uses the standard /apibroker/runLookup endpoint.
 */

import type { BinAdapter } from './base';
import type { BinAddress, BinCollection } from '../types';
import { sessionFlowAdapter } from '../factories/session-flow';

export const GSS_CODE = 'S12000048';

const BASE_URL = 'https://pkc-self.achieveservice.com';
const SESSION_URL =
  BASE_URL +
  '/authapi/isauthenticated' +
  '?uri=https%253A%252F%252Fpkc-self.achieveservice.com%252Fen%252FAchieveForms%252F' +
  '%253Fform_uri%253Dsandbox-publish%253A%252F%252FAF-Process-de9223b1-a7c6-408f-aaa3-aee33fd7f7fa' +
  '%252FAF-Stage-9fa33e2e-4c1b-4963-babf-4348ab8154bc%252Fdefinition.json' +
  '%2526redirectlink%253D%25252Fen%2526cancelRedirectLink%253D%25252Fen%2526consentMessage%253Dyes' +
  '&hostname=pkc-self.achieveservice.com&withCredentials=true';
const API_URL = BASE_URL + '/apibroker/runLookup';
const COLLECTIONS_LOOKUP_ID = '5c9267cee5efe';
const FILLFORM_REFERER = BASE_URL + '/fillform/?iframe_id=fillform-frame-1&db_id=';

const COMMON_HEADERS: Record<string, string> = {
  'Content-Type': 'application/json',
  'Accept': 'application/json',
  'User-Agent': 'Mozilla/5.0',
  'X-Requested-With': 'XMLHttpRequest',
};

interface PKCSession { sid: string; cookieHeader: string }

async function acquirePKCSession(): Promise<PKCSession | null> {
  const res = await fetch(SESSION_URL, { headers: COMMON_HEADERS }).catch(() => null);
  if (!res || !res.ok) return null;

  const data = (await res.json().catch(() => null)) as { 'auth-session'?: string } | null;
  const sid = data?.['auth-session'];
  if (!sid) return null;

  const rawCookies =
    (res.headers as unknown as { getSetCookie?: () => string[] }).getSetCookie?.() ??
    [res.headers.get('set-cookie') ?? ''].filter(Boolean);
  const cookieHeader = rawCookies.map(c => c.split(';')[0]).join('; ');

  return { sid, cookieHeader };
}

function parsePKCDate(raw?: unknown): string | null {
  if (typeof raw !== 'string' || !raw.trim()) return null;
  const m = raw.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  if (m) return `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`;
  return /^\d{4}-\d{2}-\d{2}$/.test(raw) ? raw : null;
}

interface BinStream {
  dateKey: string;
  date2Key: string;
  bin_type: BinCollection['bin_type'];
  colour: string;
  label: string;
}

const STREAMS: BinStream[] = [
  { dateKey: 'nextGeneralWasteCollectionDate',     date2Key: 'nextGeneralWasteCollectionDate2nd',
    bin_type: 'general',   colour: 'green', label: 'General waste (green bin)' },
  { dateKey: 'nextBlueCollectionDate',             date2Key: 'nextBlueWasteCollectionDate2nd',
    bin_type: 'recycling', colour: 'blue',  label: 'Paper and cardboard (blue bin)' },
  { dateKey: 'nextGreyWasteCollectionDate',        date2Key: 'nextGreyWasteCollectionDate2nd',
    bin_type: 'recycling', colour: 'grey',  label: 'Mixed containers (grey bin)' },
  { dateKey: 'nextGardenandFoodWasteCollectionDate', date2Key: 'nextGardenandFoodWasteCollectionDate2nd',
    bin_type: 'garden',    colour: 'brown', label: 'Garden and food waste (brown bin)' },
  { dateKey: 'nextPaperWasteCollectionDate',       date2Key: 'nextPaperWasteCollectionDate2nd',
    bin_type: 'recycling', colour: 'blue',  label: 'Paper waste' },
  { dateKey: 'nextGardenWasteCollectionDate',      date2Key: 'nextGardenWasteCollectionDate2nd',
    bin_type: 'garden',    colour: 'brown', label: 'Garden waste' },
];

const sessionImpl = sessionFlowAdapter<PKCSession>({
  gss_code: GSS_CODE,
  acquireSession: acquirePKCSession,

  addressUrl: () => BASE_URL,
  parseAddresses: () => [],

  collectionUrl: (_address, session) => {
    const params = new URLSearchParams({
      id: COLLECTIONS_LOOKUP_ID,
      repeat_against: '',
      noRetry: 'true',
      getOnlyTokens: 'undefined',
      log_id: '',
      app_name: 'AF-Renderer::Self',
      _: String(Date.now()),
      sid: session.sid,
    });
    return `${API_URL}?${params}`;
  },
  collectionRequestInit: (address, session) => ({
    method: 'POST',
    headers: {
      ...COMMON_HEADERS,
      Referer: FILLFORM_REFERER,
      ...(session.cookieHeader ? { Cookie: session.cookieHeader } : {}),
    },
    body: JSON.stringify({
      formValues: {
        'Bin collections': { propertyUPRNQuery: { value: address.uprn } },
      },
    }),
  }),

  parseCollections: (text): BinCollection[] => {
    let json: { integration?: { transformed?: { rows_data?: Record<string, Record<string, unknown>> } } };
    try { json = JSON.parse(text); } catch { return []; }
    const row = json?.integration?.transformed?.rows_data?.['0'];
    if (!row || typeof row !== 'object') return [];

    const today = londonDateKey(new Date());
    const out: BinCollection[] = [];
    const seen = new Set<string>();

    for (const stream of STREAMS) {
      for (const key of [stream.dateKey, stream.date2Key]) {
        const iso = parsePKCDate(row[key]);
        if (!iso || iso < today) continue;
        const dedupeKey = `${iso}:${stream.bin_type}:${stream.label}`;
        if (seen.has(dedupeKey)) continue;
        seen.add(dedupeKey);

        out.push({
          bin_type: stream.bin_type,
          date: iso,
          colour: stream.colour,
          frequency: 'unknown',
          notes: stream.label,
        });
      }
    }
    return out;
  },

  dedupe: false,
});

export const perthKinrossAdapter: BinAdapter = {
  async lookupAddresses(postcode:string):Promise<BinAddress[]>{
    // The public postcode form declined Vercel. Retain the previously
    // supported manual input there, with no call to the postcode form.
    if(!localLookup()){
      const clean=postcode.trim().toUpperCase();
      return [{uprn:'',display:clean+' — enter your UPRN',postcode:clean}];
    }
    return firmstepPicker('https://www.pkc.gov.uk/bindates',postcode,'#addressLU','#postcode_search');
  },
  getCollections: sessionImpl.getCollections,
};
