/**
 * Cardiff Council (Cyngor Caerdydd) bin day adapter.
 * GSS: W06000015
 *
 * Three council services, no browser needed:
 *
 *   1. Addresses: GET ishare.cardiff.gov.uk/getdata.aspx (LocationSearch on the
 *      "myhouse" map source) → { columns: [...], data: [[...], ...] }. We read
 *      columns by name: UniqueId is the UPRN, Name the plain-text address.
 *   2. Token: POST authwebservice.cardiff.gov.uk GetJWT (SOAP). The reply wraps
 *      a small JSON object, { access_token, expires_in }, in <GetJWTResult>.
 *      The service only answers requests that come from the council's site, so
 *      we send the Origin/Referer the council's own page sends.
 *   3. Schedule: POST api.cardiff.gov.uk/WasteManagement/api/WasteCollection
 *      with the bearer token and { systemReference, language, uprn } →
 *      { collectionWeeks: [{ date, bins: [{ binId, type }] }] }.
 *
 * An unknown postcode comes back as an empty 200 body, and a property with no
 * round as 204; both mean "nothing here". Other failures throw so callers can
 * tell "the council is down" from "no bins".
 */

import type { BinAdapter } from './base';
import type { BinAddress, BinCollection } from '../types';
import { normalisePostcode, safeFetch } from '../parsing';

const GSS_CODE = 'W06000015';

const GAZETTEER_URL = 'https://ishare.cardiff.gov.uk/getdata.aspx';
const AUTH_URL = 'https://authwebservice.cardiff.gov.uk/AuthenticationWebService.asmx?op=GetJWT';
const WASTE_URL = 'https://api.cardiff.gov.uk/WasteManagement/api/WasteCollection';
const SITE_ORIGIN = 'https://www.cardiff.gov.uk';
const TAG = 'cardiff';

const SOAP_GET_JWT =
  '<?xml version="1.0" encoding="utf-8"?>' +
  '<soap:Envelope xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" ' +
  'xmlns:xsd="http://www.w3.org/2001/XMLSchema" ' +
  'xmlns:soap="http://schemas.xmlsoap.org/soap/envelope/">' +
  '<soap:Body><GetJWT xmlns="http://tempuri.org/" /></soap:Body>' +
  '</soap:Envelope>';

export interface CardiffGazetteer {
  columns?: string[];
  data?: unknown[][];
}

export interface CardiffBin {
  binId?: string;
  type?: string;
}

export interface CardiffWeek {
  date?: string;
  bins?: CardiffBin[];
}

const SITE_HEADERS = { Origin: SITE_ORIGIN, Referer: `${SITE_ORIGIN}/` };

function compactPostcode(s: string): string {
  return s.replace(/\s+/g, '').toUpperCase();
}

function stripTags(s: string): string {
  return s.replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim();
}

/** Gazetteer rows → addresses at exactly this postcode. */
export function gazetteerToAddresses(json: CardiffGazetteer, postcode: string): BinAddress[] {
  const cols = json.columns ?? [];
  const rows = json.data;
  if (!Array.isArray(rows)) throw new Error('Cardiff: unexpected address response');
  const idx = (name: string, fallback: number) => {
    const i = cols.indexOf(name);
    return i >= 0 ? i : fallback;
  };
  const uprnCol = idx('UniqueId', 0);
  const nameCol = idx('Name', 7);
  const displayCol = idx('DisplayName', 2);
  const want = compactPostcode(postcode);

  const out: BinAddress[] = [];
  const seen = new Set<string>();
  for (const row of rows) {
    if (!Array.isArray(row)) continue;
    const uprn = String(row[uprnCol] ?? '').trim();
    if (!/^\d+$/.test(uprn) || seen.has(uprn)) continue;
    const display = stripTags(String(row[nameCol] ?? row[displayCol] ?? ''));
    if (!compactPostcode(display).includes(want)) continue;
    seen.add(uprn);
    out.push({ uprn, display, postcode });
  }
  return out;
}

/** Pull the access token out of the GetJWT SOAP reply. */
export function parseJwtResponse(xml: string): string {
  const m = /<GetJWTResult>([\s\S]*?)<\/GetJWTResult>/i.exec(xml);
  if (!m) throw new Error('Cardiff: no token in auth response');
  const inner = m[1].replace(/&quot;/g, '"').replace(/&amp;/g, '&').trim();
  let token: unknown;
  try {
    token = (JSON.parse(inner) as { access_token?: unknown }).access_token;
  } catch {
    throw new Error('Cardiff: unreadable auth response');
  }
  if (typeof token !== 'string' || token.length < 20) throw new Error('Cardiff: empty token');
  return token;
}

function binTypeFor(type: string, binId: string): BinCollection['bin_type'] {
  const t = `${type} ${binId}`;
  if (/food/i.test(t)) return 'food';
  if (/garden|green\s*waste/i.test(t)) return 'garden';
  if (/glass/i.test(t)) return 'glass';
  if (/recycl/i.test(t)) return 'recycling';
  if (/general|residual|refuse/i.test(t)) return 'general';
  if (/hygiene|nappy|clinical/i.test(t)) return 'clinical';
  return 'other';
}

const COLOUR_WORDS = /(black|blue|green|brown|grey|gray|red|purple|yellow|orange|white)/i;

function colourFor(bin_type: BinCollection['bin_type'], binId: string): string {
  const named = COLOUR_WORDS.exec(binId);
  if (named) return named[1].toLowerCase() === 'gray' ? 'grey' : named[1].toLowerCase();
  switch (bin_type) {
    case 'general': return 'black';
    case 'food': return 'brown';
    case 'garden': return 'green';
    default: return 'unknown';
  }
}

/** Today's date in London as YYYY-MM-DD. */
function londonToday(now: Date): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Europe/London', year: 'numeric', month: '2-digit', day: '2-digit',
  }).format(now);
}

/**
 * Collection weeks → upcoming collections. A bin seen in two weeks a week
 * apart is marked weekly; otherwise the window is too short to say.
 */
export function weeksToCollections(weeks: CardiffWeek[], now: Date = new Date()): BinCollection[] {
  const today = londonToday(now);
  const rows: Array<{ date: string; bin: CardiffBin; bin_type: BinCollection['bin_type'] }> = [];
  for (const week of weeks) {
    const date = typeof week.date === 'string' ? week.date.slice(0, 10) : '';
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || date < today) continue;
    for (const bin of week.bins ?? []) {
      rows.push({ date, bin, bin_type: binTypeFor(bin.type ?? '', bin.binId ?? '') });
    }
  }

  const datesByType = new Map<string, number[]>();
  for (const r of rows) {
    const list = datesByType.get(r.bin_type) ?? [];
    list.push(Date.parse(`${r.date}T00:00:00Z`));
    datesByType.set(r.bin_type, list);
  }
  const weekly = new Set<string>();
  for (const [type, list] of datesByType) {
    const sorted = [...new Set(list)].sort((a, b) => a - b);
    if (sorted.some((t, i) => i > 0 && t - sorted[i - 1] === 7 * 86_400_000)) weekly.add(type);
  }

  const out: BinCollection[] = rows.map(({ date, bin, bin_type }) => ({
    bin_type,
    date,
    colour: colourFor(bin_type, bin.binId ?? ''),
    frequency: weekly.has(bin_type) ? 'weekly' : 'unknown',
    notes: bin.binId?.trim() || bin.type?.trim() || undefined,
  }));
  // Keyed on the bin too: some homes have separate red and blue recycling
  // bins on the same day, which a (date, type) dedupe would merge.
  const seen = new Set<string>();
  return out
    .filter(c => {
      const key = `${c.date}:${c.bin_type}:${c.notes ?? ''}`;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    })
    .sort((a, b) => a.date.localeCompare(b.date));
}

async function getToken(): Promise<string> {
  const res = await safeFetch(AUTH_URL, {
    method: 'POST',
    tag: TAG,
    headers: { 'Content-Type': 'text/xml; charset=UTF-8', ...SITE_HEADERS },
    body: SOAP_GET_JWT,
  });
  if (!res) throw new Error('Cardiff: auth request failed');
  if (!res.ok) throw new Error(`Cardiff: auth HTTP ${res.status}`);
  return parseJwtResponse(await res.text());
}

export const cardiffAdapter: BinAdapter = {
  async lookupAddresses(rawPostcode: string): Promise<BinAddress[]> {
    const postcode = normalisePostcode(rawPostcode);
    const qs = new URLSearchParams({
      mapsource: 'Cardiff_Live/myhouse',
      location: postcode,
      service: 'LocationSearch',
      RequestType: 'LocationSearch',
      pagesize: '100',
      startnum: '1',
      gettotals: 'false',
    });
    const res = await safeFetch(`${GAZETTEER_URL}?${qs}`, {
      tag: TAG,
      headers: { Accept: 'application/json, */*', Referer: 'https://ishare.cardiff.gov.uk/' },
    });
    if (!res) throw new Error('Cardiff: address request failed');
    if (!res.ok) throw new Error(`Cardiff: address HTTP ${res.status}`);
    // The gazetteer answers an unknown postcode with an empty 200 body.
    const text = (await res.text()).trim();
    if (!text) return [];
    let json: CardiffGazetteer;
    try {
      json = JSON.parse(text) as CardiffGazetteer;
    } catch {
      throw new Error('Cardiff: unexpected address response');
    }
    return gazetteerToAddresses(json, postcode);
  },

  async getCollections(address: BinAddress): Promise<BinCollection[]> {
    const uprn = String(address.uprn).trim();
    if (!/^\d+$/.test(uprn)) throw new Error('Cardiff: invalid UPRN');
    const token = await getToken();
    const res = await safeFetch(WASTE_URL, {
      method: 'POST',
      tag: TAG,
      headers: {
        Accept: 'application/json, text/javascript, */*; q=0.01',
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json; charset=UTF-8',
        ...SITE_HEADERS,
      },
      body: JSON.stringify({ systemReference: 'web', language: 'eng', uprn: Number(uprn) }),
    });
    if (!res) throw new Error('Cardiff: collection request failed');
    if (!res.ok) throw new Error(`Cardiff: collection HTTP ${res.status}`);
    // 204 / empty body: the council holds no round for this property.
    const text = res.status === 204 ? '' : (await res.text()).trim();
    if (!text) return [];
    let data: { collectionWeeks?: CardiffWeek[] };
    try {
      data = JSON.parse(text) as { collectionWeeks?: CardiffWeek[] };
    } catch {
      throw new Error('Cardiff: unexpected collection response');
    }
    if (!Array.isArray(data.collectionWeeks)) throw new Error('Cardiff: unexpected collection response');
    return weeksToCollections(data.collectionWeeks);
  },
};

export { GSS_CODE as CARDIFF_GSS_CODE };
