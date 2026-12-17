/**
 * St Albans City and District Council bin day adapter.
 * GSS: E07000240
 *
 * The council's "Rubbish collections" page links to its Cadcorp NoticeBoard
 * (gis.stalbans.gov.uk/NoticeBoard9). The NoticeBoard page talks to two
 * ASP.NET JSON web services, which answer plain POSTs:
 *
 *   1. POST quicksearch.asmx/GetMoreResults
 *        { searchId: 4, filter: <postcode>, startIndex, endIndex }
 *        → { d: { Data: [{ Columns: [{ Name: "ADDRESS" | "UPRN" | ..., Value }] }],
 *                 MoreDataAvailable } }
 *   2. POST VeoliaProxy.NoticeBoard.asmx/GetServicesByUprnAndNoticeBoard
 *        { uprn, noticeBoard: "default" }
 *        → { d: [{ ServiceName, ServiceHeaders: [{ TaskType, Next, Last,
 *                                                  ScheduleDescription }] }] }
 *
 * The Veolia service gives the next date per round (not a full calendar).
 */

import type { BinAdapter } from './base';
import type { BinAddress, BinCollection } from '../types';
import {
  dedupeCollections,
  inferBinType,
  inferFrequency,
  normalisePostcode,
  redactUrl,
  safeFetch,
} from '../parsing';

const GSS_CODE = 'E07000240';
const BASE = 'https://gis.stalbans.gov.uk/NoticeBoard9';
const PAGE_URL = `${BASE}/NoticeBoard.aspx`;
const SEARCH_URL = `${BASE}/quicksearch.asmx/GetMoreResults`;
const SERVICES_URL = `${BASE}/VeoliaProxy.NoticeBoard.asmx/GetServicesByUprnAndNoticeBoard`;
/** The "Select your address" search configured on the NoticeBoard page. */
const ADDRESS_SEARCH_ID = 4;
const NOTICE_BOARD = 'default';
const PAGE_SIZE = 100;
const MAX_PAGES = 5;
const TAG = 'st-albans';

export interface StAlbansSearchResponse {
  d?: {
    Data?: Array<{ Columns?: Array<{ Name?: string; Value?: unknown }> }> | null;
    MoreDataAvailable?: boolean;
  };
}

export interface StAlbansServicesResponse {
  d?: Array<{
    ServiceName?: string;
    ServiceHeaders?: Array<{
      TaskType?: string;
      Next?: string | null;
      Last?: string | null;
      ScheduleDescription?: string | null;
    }> | null;
  }> | null;
}

function londonDate(d: Date): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Europe/London', year: 'numeric', month: '2-digit', day: '2-digit',
  }).format(d);
}

async function postJson(url: string, body: unknown): Promise<unknown> {
  const res = await safeFetch(url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      Accept: 'application/json, text/javascript, */*; q=0.01',
      'X-Requested-With': 'XMLHttpRequest',
      Referer: PAGE_URL,
    },
    body: JSON.stringify(body),
    tag: TAG,
  });
  if (!res) throw new Error(`St Albans NoticeBoard unreachable (${redactUrl(url)})`);
  if (!res.ok) throw new Error(`St Albans NoticeBoard HTTP ${res.status} (${redactUrl(url)})`);
  try {
    return await res.json();
  } catch {
    throw new Error(`St Albans NoticeBoard returned non-JSON (${redactUrl(url)})`);
  }
}

function compact(s: string): string {
  return s.replace(/\s+/g, '').toUpperCase();
}

export function parseAddresses(body: StAlbansSearchResponse, postcode: string): BinAddress[] {
  const out: BinAddress[] = [];
  const want = compact(postcode);
  for (const row of body.d?.Data ?? []) {
    const cols = new Map((row.Columns ?? []).map(c => [String(c.Name ?? '').toUpperCase(), c.Value]));
    const uprn = String(cols.get('UPRN') ?? '').trim();
    const display = String(cols.get('ADDRESS') ?? '').replace(/\s+/g, ' ').trim();
    if (!/^\d+$/.test(uprn) || !display) continue;
    // The search is free text; keep only rows in the requested postcode.
    if (!compact(display).endsWith(want)) continue;
    out.push({ uprn, display, postcode });
  }
  return out;
}

/** St Albans' own colours: brown refuse bin, black recycling bin, green garden bin. */
function colourFor(type: BinCollection['bin_type']): string {
  switch (type) {
    case 'general': return 'brown';
    case 'recycling': return 'black';
    case 'garden': return 'green';
    default: return 'unknown';
  }
}

/** "Every Friday fortnightly" → fortnightly; a bare "Every Friday" is weekly. */
function frequencyOf(desc: string): BinCollection['frequency'] {
  const known = inferFrequency(desc);
  if (known !== 'unknown') return known;
  return /^\s*every\s+(?:mon|tues|wednes|thurs|fri|satur|sun)day\s*$/i.test(desc) ? 'weekly' : 'unknown';
}

export function parseServices(body: StAlbansServicesResponse, now: Date = new Date()): BinCollection[] {
  const today = londonDate(now);
  const out: BinCollection[] = [];
  for (const service of body.d ?? []) {
    for (const h of service.ServiceHeaders ?? []) {
      if (!h.Next) continue;
      const when = new Date(h.Next);
      if (Number.isNaN(when.getTime())) continue;
      const date = londonDate(when);
      if (date < today) continue;
      const name = (service.ServiceName || h.TaskType || '').trim();
      const bin_type = inferBinType(`${name} ${h.TaskType ?? ''}`);
      out.push({
        bin_type,
        date,
        colour: colourFor(bin_type),
        frequency: frequencyOf(h.ScheduleDescription ?? ''),
        notes: name || undefined,
      });
    }
  }
  return dedupeCollections(out).sort((a, b) => a.date.localeCompare(b.date));
}

export const stAlbansAdapter: BinAdapter = {
  async lookupAddresses(rawPostcode: string): Promise<BinAddress[]> {
    const postcode = normalisePostcode(rawPostcode);
    const out: BinAddress[] = [];
    for (let page = 0; page < MAX_PAGES; page++) {
      const body = (await postJson(SEARCH_URL, {
        searchId: ADDRESS_SEARCH_ID,
        filter: postcode,
        startIndex: page * PAGE_SIZE,
        endIndex: (page + 1) * PAGE_SIZE - 1,
      })) as StAlbansSearchResponse;
      if (!body?.d || typeof body.d !== 'object') {
        throw new Error('St Albans NoticeBoard: unexpected address response');
      }
      out.push(...parseAddresses(body, postcode));
      if (!body.d.MoreDataAvailable || !(body.d.Data ?? []).length) break;
    }
    const seen = new Set<string>();
    return out.filter(a => (seen.has(a.uprn) ? false : (seen.add(a.uprn), true)));
  },

  async getCollections(address: BinAddress): Promise<BinCollection[]> {
    const uprn = String(address.uprn).trim();
    if (!/^\d+$/.test(uprn)) throw new Error('St Albans NoticeBoard: invalid UPRN');
    const body = (await postJson(SERVICES_URL, { uprn, noticeBoard: NOTICE_BOARD })) as StAlbansServicesResponse;
    if (!body || !Array.isArray(body.d)) {
      throw new Error('St Albans NoticeBoard: unexpected services response');
    }
    return parseServices(body);
  },
};

export { GSS_CODE as ST_ALBANS_GSS_CODE };
