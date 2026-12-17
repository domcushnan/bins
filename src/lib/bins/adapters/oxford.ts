/**
 * Oxford City Council bin day adapter.
 * GSS: E07000178
 *
 * "Find your bin collection day" on oxford.gov.uk is a Jadu XFP form
 * (/xfp/form/142). It is a stateful multipart form keyed on a session cookie
 * and a __token that changes on every page:
 *
 *   1. GET  /xfp/form/142                     → __token, page number, cookie
 *   2. POST the postcode with the "ic" (address lookup) callback
 *        → the same page with a <select> of UPRNs
 *   3. POST the chosen UPRN with next=Next
 *        → a results page with one line per stream, e.g.
 *          "Your next refuse collections: Thursday 24 December 2026, Thursday 07 January 2027"
 *
 * getCollections replays the whole flow for the chosen address.
 */

import type { BinAdapter } from './base';
import type { BinAddress, BinCollection } from '../types';
import {
  dedupeCollections,
  inferBinType,
  normalisePostcode,
  parseUkDate,
  redactUrl,
  safeFetch,
} from '../parsing';

const GSS_CODE = 'E07000178';
const FORM_ID = '142';
const FORM_URL = `https://www.oxford.gov.uk/xfp/form/${FORM_ID}`;
const QUESTION = 'q6ad4e3bf432c83230a0347a6eea6c805c672efeb';
const TAG = 'oxford';

interface FormPage {
  cookie: string;
  token: string;
  page: string;
  html: string;
}

function decodeEntities(s: string): string {
  return s
    .replace(/&nbsp;/g, ' ')
    .replace(/&quot;/g, '"')
    .replace(/&#0?39;|&#x27;|&apos;/gi, "'")
    .replace(/&amp;/g, '&');
}

function text(fragment: string): string {
  return decodeEntities(fragment.replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim();
}

function mergeCookies(existing: string, res: Response): string {
  const jar = new Map<string, string>();
  for (const part of existing.split(';')) {
    const [k, ...v] = part.trim().split('=');
    if (k) jar.set(k, v.join('='));
  }
  const list = typeof res.headers.getSetCookie === 'function' ? res.headers.getSetCookie() : [];
  for (const c of list) {
    const [pair] = c.split(';');
    const [k, ...v] = pair.trim().split('=');
    if (k) jar.set(k, v.join('='));
  }
  return [...jar].map(([k, v]) => `${k}=${v}`).join('; ');
}

async function request(init: RequestInit, cookie: string): Promise<FormPage> {
  const res = await safeFetch(FORM_URL, {
    ...init,
    headers: {
      Accept: 'text/html,application/xhtml+xml',
      Referer: FORM_URL,
      ...(cookie ? { Cookie: cookie } : {}),
    },
    tag: TAG,
  });
  if (!res) throw new Error(`Oxford bin form unreachable (${redactUrl(FORM_URL)})`);
  if (!res.ok) throw new Error(`Oxford bin form HTTP ${res.status} (${redactUrl(FORM_URL)})`);
  const html = await res.text();
  const token = /name="__token"\s+value="([^"]+)"/.exec(html)?.[1];
  const page = /name="page"\s+id="page"\s+value="(\d+)"/.exec(html)?.[1];
  if (!token || !page) throw new Error('Oxford bin form: page did not contain the form');
  return { cookie: mergeCookies(cookie, res), token, page, html };
}

function formFields(state: FormPage, postcode: string): FormData {
  const fd = new FormData();
  fd.set('__token', state.token);
  fd.set('page', state.page);
  fd.set('locale', 'en_GB');
  fd.set('injectedParams', JSON.stringify({ formID: FORM_ID }));
  fd.set(`${QUESTION}_0_0`, postcode);
  return fd;
}

async function searchPostcode(postcode: string): Promise<FormPage> {
  const start = await request({ method: 'GET' }, '');
  const fd = formFields(start, postcode);
  fd.set('callback', JSON.stringify({ action: 'ic', element: QUESTION, data: 0, tableRow: -1 }));
  return request({ method: 'POST', body: fd }, start.cookie);
}

/** Parse the address <select> the postcode lookup returns. */
export function parseAddresses(html: string, postcode: string): BinAddress[] {
  const select = new RegExp(`<select[^>]*name="${QUESTION}_1_0"[\\s\\S]*?</select>`).exec(html);
  if (!select) return [];
  const out: BinAddress[] = [];
  const optRe = /<option\s+value="([^"]*)"([^>]*)>([\s\S]*?)<\/option>/gi;
  let m: RegExpExecArray | null;
  while ((m = optRe.exec(select[0])) !== null) {
    const uprn = m[1].trim();
    if (!/^\d+$/.test(uprn) || /data-xfp="false"/i.test(m[2])) continue;
    const display = text(m[3]);
    if (!display) continue;
    out.push({ uprn, display, postcode });
  }
  return out;
}

const STREAMS: Record<string, { bin_type: BinCollection['bin_type']; colour: string }> = {
  refuse: { bin_type: 'general', colour: 'green' },
  recycling: { bin_type: 'recycling', colour: 'blue' },
  garden: { bin_type: 'garden', colour: 'brown' },
  food: { bin_type: 'food', colour: 'unknown' },
};

const COLOUR_WORDS = ['green', 'blue', 'brown', 'black', 'grey', 'purple'];

function today(now: Date): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Europe/London', year: 'numeric', month: '2-digit', day: '2-digit',
  }).format(now);
}

/**
 * Parse the results page. Each stream is a paragraph:
 *   <p><img alt="Recycling bin" src="/images/BlueRecyclingBin.png">Your next
 *   recycling collections: Thursday 31 December 2026, Thursday 14 January 2027</p>
 */
export function parseCollections(html: string, now: Date = new Date()): BinCollection[] {
  const from = today(now);
  const out: BinCollection[] = [];
  const paraRe = /<p\b[^>]*>([\s\S]*?)<\/p>/gi;
  let m: RegExpExecArray | null;
  while ((m = paraRe.exec(html)) !== null) {
    const line = text(m[1]);
    const hit = /your next ([a-z ]+?) collections?\s*:\s*(.+)$/i.exec(line);
    if (!hit) continue;
    const stream = hit[1].trim().toLowerCase();
    const known = STREAMS[stream];
    // The bin picture's file name carries its colour ("/images/GreenRefuseBin.png").
    const src = (/<img[^>]*\bsrc="([^"]*)"/i.exec(m[1])?.[1] ?? '').split('/').pop() ?? '';
    const imgColour = COLOUR_WORDS.find(c => src.toLowerCase().startsWith(c));
    const bin_type = known?.bin_type ?? inferBinType(stream);
    const colour = imgColour ?? known?.colour ?? 'unknown';
    const label = `${stream.charAt(0).toUpperCase()}${stream.slice(1)} collection`;
    for (const part of hit[2].split(',')) {
      const date = parseUkDate(part.trim(), now);
      if (!date || date < from) continue;
      out.push({ bin_type, date, colour, frequency: 'unknown', notes: label });
    }
  }
  return dedupeCollections(out).sort((a, b) => a.date.localeCompare(b.date));
}

export const oxfordAdapter: BinAdapter = {
  async lookupAddresses(rawPostcode: string): Promise<BinAddress[]> {
    const postcode = normalisePostcode(rawPostcode);
    const state = await searchPostcode(postcode);
    return parseAddresses(state.html, postcode);
  },

  async getCollections(address: BinAddress): Promise<BinCollection[]> {
    const postcode = normalisePostcode(address.postcode);
    const state = await searchPostcode(postcode);
    if (!parseAddresses(state.html, postcode).some(a => a.uprn === address.uprn)) {
      throw new Error('Oxford bin form: address not offered for its postcode');
    }
    const fd = formFields(state, postcode);
    fd.set(`${QUESTION}_1_0`, address.uprn);
    fd.set('next', 'Next');
    const result = await request({ method: 'POST', body: fd }, state.cookie);
    if (!/your next [a-z ]+ collections?/i.test(result.html)) {
      // A property with no scheduled rounds still gets the results heading.
      if (/Next Collection Dates/i.test(result.html)) return [];
      throw new Error('Oxford bin form: unexpected results page');
    }
    return parseCollections(result.html);
  },
};

export { GSS_CODE as OXFORD_GSS_CODE };
