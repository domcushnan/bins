/**
 * South Lanarkshire Council bin day adapter.
 * GSS: S12000029
 *
 * The council replaced its per-street Jadu directory with a Jadu XFP form
 * (/xfp/form/831, linked from "Bin collection dates"). It is a stateful
 * three-step multipart form, keyed on a PHPSESSID cookie and a rotating
 * __token:
 *   1. GET  /xfp/form/831                         → __token + cookie
 *   2. POST postcode with the "ic" (lookup) callback → <select> of UPRNs
 *   3. POST the chosen UPRN with next=Next         → #bin-table with the
 *      next date for each bin (dd/mm/yyyy).
 *
 * getCollections replays all three steps for the chosen address.
 */

import type { BinAdapter } from './base';
import type { BinAddress, BinCollection } from '../types';
import { safeFetch, redactUrl, normalisePostcode, parseUkDate, dedupeCollections } from '../parsing';

export const GSS_CODE = 'S12000029';

const BASE = 'https://www.southlanarkshire.gov.uk';
const FORM_URL = `${BASE}/xfp/form/831`;
const FORM_PAGE = '3956';
const QUESTION = 'qe317470a539308eb2748f7382025636415ab0fcb';
const TAG = 'SouthLanarkshireAdapter';

interface FormState {
  cookie: string;
  token: string;
  html: string;
}

function decodeEntities(s: string): string {
  return s
    .replace(/&amp;/g, '&')
    .replace(/&#0?39;|&#x27;|&apos;/gi, "'")
    .replace(/&quot;/g, '"')
    .replace(/&nbsp;/g, ' ');
}

function extractToken(html: string): string | null {
  return html.match(/name="__token"\s+value="([^"]+)"/)?.[1] ?? null;
}

function extractCookies(res: Response, existing: string): string {
  const jar = new Map<string, string>();
  for (const part of existing.split(';')) {
    const [k, ...v] = part.trim().split('=');
    if (k) jar.set(k, v.join('='));
  }
  const headers = res.headers as unknown as { getSetCookie?: () => string[] };
  const set = headers.getSetCookie?.() ?? (res.headers.get('set-cookie') ?? '').split(/,(?=\s*[^;,=\s]+=)/);
  for (const c of set) {
    const [pair] = c.split(';');
    const [k, ...v] = pair.trim().split('=');
    if (k) jar.set(k, v.join('='));
  }
  return [...jar.entries()].map(([k, v]) => `${k}=${v}`).join('; ');
}

async function request(url: string, init: RequestInit, cookie: string): Promise<FormState | null> {
  const res = await safeFetch(url, {
    ...init,
    headers: {
      Accept: 'text/html,application/xhtml+xml',
      'Accept-Language': 'en-GB,en;q=0.9',
      Referer: FORM_URL,
      ...(cookie ? { Cookie: cookie } : {}),
      ...(init.headers as Record<string, string> | undefined),
    },
    tag: TAG,
  });
  if (!res || !res.ok) {
    if (res) console.warn(`[${TAG}] HTTP ${res.status} for ${redactUrl(url)}`);
    return null;
  }
  const html = await res.text().catch(() => '');
  return { cookie: extractCookies(res, cookie), token: extractToken(html) ?? '', html };
}

function baseFields(state: FormState): FormData {
  const fd = new FormData();
  fd.set('__token', state.token);
  fd.set('page', FORM_PAGE);
  fd.set('locale', 'en_GB');
  fd.set('injectedParams', JSON.stringify({ formID: '831' }));
  return fd;
}

/** Steps 1–2: open the form and run the postcode lookup. */
async function lookup(postcode: string): Promise<FormState | null> {
  const start = await request(FORM_URL, { method: 'GET' }, '');
  if (!start?.token) return null;
  const fd = baseFields(start);
  fd.set(`${QUESTION}_0_0`, postcode);
  fd.set('callback', JSON.stringify({ action: 'ic', element: QUESTION, data: 0, tableRow: -1 }));
  return request(FORM_URL, { method: 'POST', body: fd }, start.cookie);
}

/** Parse the property <select> from the lookup response. */
export function parseAddresses(html: string, postcode: string): BinAddress[] {
  const out: BinAddress[] = [];
  const optRe = /<option\s+value="([^"]*)"([^>]*)>([\s\S]*?)<\/option>/gi;
  let m: RegExpExecArray | null;
  while ((m = optRe.exec(html)) !== null) {
    const value = m[1].trim();
    const attrs = m[2];
    const display = decodeEntities(m[3].replace(/<[^>]+>/g, '')).replace(/\s+/g, ' ').trim();
    // "I cannot find my property" is data-xfp="false"; the placeholder has no value.
    if (!value || /data-xfp="false"/i.test(attrs) || !/^\d+$/.test(value)) continue;
    if (!display || /please choose|cannot find/i.test(display)) continue;
    out.push({ uprn: value, display, postcode });
  }
  return out;
}

function inferBinType(label: string): BinCollection['bin_type'] {
  const t = label.toLowerCase();
  if (t.includes('non-recycl') || t.includes('black') || t.includes('general')) return 'general';
  if (t.includes('food') || t.includes('garden') || t.includes('burgundy')) return 'garden';
  if (t.includes('glass') || t.includes('cans') || t.includes('grey')) return 'glass';
  if (t.includes('paper') || t.includes('card') || t.includes('blue') || t.includes('recycl')) return 'recycling';
  return 'other';
}

function inferColour(label: string): string {
  const t = label.toLowerCase();
  if (t.includes('black/green')) return 'black';
  if (t.includes('burgundy')) return 'burgundy';
  if (t.includes('blue')) return 'blue';
  if (t.includes('grey') || t.includes('gray')) return 'grey';
  if (t.includes('black')) return 'black';
  if (t.includes('green')) return 'green';
  return 'unknown';
}

/** Parse the #bin-table of next collection dates. */
export function parseCollections(html: string): BinCollection[] {
  const start = html.search(/id="bin-table"/i);
  if (start < 0) return [];
  const end = html.indexOf('</table>', start);
  const table = html.slice(start, end < 0 ? undefined : end);

  const out: BinCollection[] = [];
  const rowRe = /<tr[^>]*>([\s\S]*?)<\/tr>/gi;
  let rm: RegExpExecArray | null;
  while ((rm = rowRe.exec(table)) !== null) {
    const cells = [...rm[1].matchAll(/<td[^>]*>([\s\S]*?)<\/td>/gi)].map(c => c[1]);
    if (cells.length < 3) continue;
    // Bin name is the first <p>/<a> of the type cell; ignore the advisory text.
    const typeCell = cells[1];
    const name = decodeEntities(
      (typeCell.match(/<a[^>]*>([\s\S]*?)<\/a>/i)?.[1] ?? typeCell).replace(/<[^>]+>/g, ' '),
    ).replace(/\s+/g, ' ').trim();
    const dateText = cells[2].replace(/<[^>]+>/g, ' ');
    const dates = dateText.match(/\d{1,2}\/\d{1,2}\/\d{4}/g) ?? [];
    for (const d of dates) {
      const iso = parseUkDate(d);
      if (!iso) continue;
      out.push({
        bin_type: inferBinType(name),
        date: iso,
        colour: inferColour(name),
        frequency: 'fortnightly',
        notes: name || undefined,
      });
    }
  }
  return dedupeCollections(out);
}

export const southLanarkshireAdapter: BinAdapter = {
  async lookupAddresses(postcode: string): Promise<BinAddress[]> {
    const clean = normalisePostcode(postcode);
    try {
      const state = await lookup(clean);
      if (!state) return [];
      return parseAddresses(state.html, clean);
    } catch (err) {
      console.error(`[${TAG}] lookupAddresses error:`, String(err));
      return [];
    }
  },

  async getCollections(address: BinAddress): Promise<BinCollection[]> {
    try {
      const clean = normalisePostcode(address.postcode);
      const state = await lookup(clean);
      if (!state?.token) return [];
      const fd = baseFields(state);
      fd.set(`${QUESTION}_0_0`, clean);
      fd.set(`${QUESTION}_1_0`, address.uprn);
      fd.set('next', 'Next');
      const result = await request(FORM_URL, { method: 'POST', body: fd }, state.cookie);
      if (!result) return [];
      return parseCollections(result.html);
    } catch (err) {
      console.error(`[${TAG}] getCollections error:`, String(err));
      return [];
    }
  },
};
