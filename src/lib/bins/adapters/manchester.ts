/**
 * Manchester City Council (E08000003) bin day adapter.
 *
 * Verint eForms Cloud Services, form `sr_bin_coll_day_checker`
 * (https://manchester.form.uk.empro.verintcloudservices.com). Each call's
 * `Authorization` response header is the token for the next call.
 *
 *   1. GET  /api/citizen                         → auth token + cookie
 *   2. GET  /api/form/sr_bin_coll_day_checker    → auth token
 *   3. POST /api/widget?action=propertysearch&actionedby=location_search_property
 *      Body {name, data:{postcode}} → [{value: Verint object id, label: address}]
 *   4. POST /api/custom?action=retrieve-property  Body {data:{object_id}}
 *      → {data:{UPRN, address, postcode, ...}}
 *   5. POST /api/custom?action=bin_checker-get_bin_col_info
 *      Body {data:{uprn, nextCollectionFromDate, nextCollectionToDate}} (YYYY-MM-DD)
 *      → {data:{ahtm_dates_black_bin: "DD/MM/YYYY 00:00:00;...", ...}}
 *
 * BinAddress.uprn holds the Verint object id from step 3; getCollections
 * re-runs steps 1, 2, 4 and 5 for it.
 */

import type { BinAdapter } from './base';
import type { BinAddress, BinCollection } from '../types';
import { BROWSER_UA } from './_verint-gm';
import { normalisePostcode, parseUkDate, safeFetch } from '../parsing';

export const GSS_CODE = 'E08000003';
const BASE = 'https://manchester.form.uk.empro.verintcloudservices.com';
const FORM_NAME = 'sr_bin_coll_day_checker';
const TAG = 'ManchesterAdapter';
/** The council's own form asks for 36 days ahead; the API serves more if asked. */
const LOOKAHEAD_DAYS = 56;

interface Session { auth: string; cookie: string }

function headers(s: Session): Record<string, string> {
  return {
    'User-Agent': BROWSER_UA,
    'Accept': 'application/json',
    'Content-Type': 'application/json',
    'Authorization': s.auth,
    'Cookie': s.cookie,
  };
}

async function openSession(): Promise<Session | null> {
  const r1 = await safeFetch(`${BASE}/api/citizen?archived=Y&preview=false&locale=en`, {
    headers: { 'Accept': 'application/json' }, tag: TAG,
  });
  const auth1 = r1?.headers.get('authorization');
  if (!r1 || !auth1) return null;
  const cookie = r1.headers.get('set-cookie')?.split(';')[0] ?? '';
  const r2 = await safeFetch(`${BASE}/api/form/${FORM_NAME}?preview=false&locale=en`, {
    headers: { 'Accept': 'application/json', 'Authorization': auth1, 'Cookie': cookie }, tag: TAG,
  });
  const auth2 = r2?.headers.get('authorization');
  if (!r2?.ok || !auth2) return null;
  return { auth: auth2, cookie };
}

/** POST a form action; advances the session's auth token. */
async function post<T>(s: Session, path: string, data: Record<string, string>): Promise<T | null> {
  const res = await safeFetch(`${BASE}${path}`, {
    method: 'POST',
    headers: headers(s),
    body: JSON.stringify({ name: FORM_NAME, data, email: '', caseid: '', xref: '', xref1: '', xref2: '' }),
    tag: TAG,
  });
  if (!res) return null;
  s.auth = res.headers.get('authorization') ?? s.auth;
  if (!res.ok) {
    console.warn(`[${TAG}] HTTP ${res.status} for ${path.split('?')[0]}`);
    return null;
  }
  return (await res.json().catch(() => null)) as T | null;
}

const isoDay = (d: Date) => d.toISOString().slice(0, 10);

const BIN_FIELDS: Array<{ key: string; bin_type: BinCollection['bin_type']; colour: string; notes: string }> = [
  { key: 'ahtm_dates_black_bin',            bin_type: 'general',   colour: 'grey',  notes: 'Grey bin (general waste)' },
  { key: 'ahtm_dates_brown_commingled_bin', bin_type: 'recycling', colour: 'brown', notes: 'Brown bin (glass, cans and plastics)' },
  { key: 'ahtm_dates_blue_pulpable_bin',    bin_type: 'recycling', colour: 'blue',  notes: 'Blue bin (paper and card)' },
  { key: 'ahtm_dates_green_organic_bin',    bin_type: 'garden',    colour: 'green', notes: 'Green bin (garden and food waste)' },
];

/**
 * Parse the bin_checker-get_bin_col_info `data` object. Each date field is a
 * `;`-separated list of "DD/MM/YYYY 00:00:00" values (whitespace between).
 * Two bins of the same type on one day (brown + blue recycling) are kept
 * apart by colour.
 */
export function parseManchesterBinData(data: Record<string, unknown>): BinCollection[] {
  const out: BinCollection[] = [];
  const seen = new Set<string>();
  for (const { key, bin_type, colour, notes } of BIN_FIELDS) {
    const raw = typeof data[key] === 'string' ? (data[key] as string) : '';
    const dates = raw.split(';').map(s => s.trim()).filter(Boolean)
      .map(s => parseUkDate(s.replace(/\s+\d{1,2}:\d{2}(:\d{2})?$/, '')))
      .filter((d): d is string => !!d)
      .sort();
    const gaps = dates.slice(1).map((d, i) => (Date.parse(d) - Date.parse(dates[i])) / 86_400_000);
    const frequency: BinCollection['frequency'] =
      gaps.length && gaps.every(g => g === 7) ? 'weekly'
        : gaps.length && gaps.every(g => g === 14) ? 'fortnightly'
          : 'unknown';
    for (const date of dates) {
      const k = `${date}:${colour}`;
      if (seen.has(k)) continue;
      seen.add(k);
      out.push({ bin_type, date, colour, frequency, notes });
    }
  }
  return out.sort((a, b) => a.date.localeCompare(b.date));
}

async function lookupAddresses(postcode: string): Promise<BinAddress[]> {
  const pc = normalisePostcode(postcode);
  const s = await openSession();
  if (!s) return [];
  const json = await post<{ data?: Array<{ value?: string; label?: string }> }>(
    s,
    '/api/widget?action=propertysearch&actionedby=location_search_property&loadform=true&access=citizen&locale=en',
    { addressnumber: '', streetname: '', postcode: pc },
  );
  return (json?.data ?? [])
    .filter(r => r.value && r.label)
    .map(r => ({ uprn: r.value!, display: r.label!.trim(), postcode: pc }));
}

async function getCollections(address: BinAddress): Promise<BinCollection[]> {
  const s = await openSession();
  if (!s) return [];
  const prop = await post<{ data?: { UPRN?: string } }>(
    s,
    '/api/custom?action=retrieve-property&actionedby=_KDF_optionSelected&loadform=true&access=citizen&locale=en',
    { object_id: address.uprn },
  );
  const uprn = prop?.data?.UPRN;
  if (!uprn) {
    console.warn(`[${TAG}] retrieve-property returned no UPRN`);
    return [];
  }
  const today = new Date();
  const json = await post<{ data?: Record<string, unknown> }>(
    s,
    '/api/custom?action=bin_checker-get_bin_col_info&actionedby=_KDF_custom&loadform=true&access=citizen&locale=en',
    {
      uprn,
      nextCollectionFromDate: isoDay(today),
      nextCollectionToDate: isoDay(new Date(today.getTime() + LOOKAHEAD_DAYS * 86_400_000)),
    },
  );
  return json?.data ? parseManchesterBinData(json.data) : [];
}

export const manchesterAdapter: BinAdapter = { lookupAddresses, getCollections };
export { GSS_CODE as MANCHESTER_GSS_CODE };
