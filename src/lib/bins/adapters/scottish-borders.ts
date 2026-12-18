/**
 * Scottish Borders (S12000026) bin day adapter.
 *
 * The council's /bincollections page links to an embeddable Bartec Municipal
 * collection calendar (ASP.NET Razor Pages). The data the Syncfusion widgets
 * show is serialised into the page server-side, so plain HTTP works:
 *
 *   1. GET  /Embeddable/CollectionCalendar
 *        → antiforgery cookie + __RequestVerificationToken
 *   2. POST ?handler=SearchPostcode (SelectedPostcode, token) → 302 back;
 *      GET  /Embeddable/CollectionCalendar → the address DropDownList's
 *        dataSource JSON (UPRN, Premises, PostCode)
 *   3. POST ?handler=SelectPrem (SelectedPostcode, SelectedPremises=UPRN,
 *        token) → page whose Schedule eventSettings.dataSource JSON lists
 *        the published collections (Subject, StartTime)
 *
 * The flow only selects options in the page; nothing is submitted or saved.
 */

import type { BinAdapter } from './base';
import type { BinAddress, BinCollection } from '../types';
import { assertNotBlocked, dedupeCollections, normalisePostcode, safeFetch } from '../parsing';
import { londonDateKey } from '../collection-time';

export const SCOTTISH_BORDERS_GSS_CODE = 'S12000026';
const ORIGIN = 'https://scotborders-live-portal.bartecmunicipal.com';
const PAGE = `${ORIGIN}/Embeddable/CollectionCalendar`;
const TAG = 'ScottishBorders';

interface Session {
  cookies: Map<string, string>;
  token: string;
}

function absorbCookies(res: Response, jar: Map<string, string>): void {
  const list = typeof res.headers.getSetCookie === 'function' ? res.headers.getSetCookie() : [];
  for (const c of list) {
    const pair = c.split(';')[0].trim();
    const eq = pair.indexOf('=');
    if (eq > 0) jar.set(pair.slice(0, eq), pair.slice(eq + 1));
  }
}

function cookieHeader(jar: Map<string, string>): string {
  return [...jar].map(([k, v]) => `${k}=${v}`).join('; ');
}

function tokenOf(html: string): string | null {
  return html.match(/name="__RequestVerificationToken"[^>]*value="([^"]+)"/)?.[1] ?? null;
}

/** GET the calendar page; strict (assertNotBlocked) for address lookups. */
async function getPage(jar: Map<string, string>, strict: boolean): Promise<string> {
  const res = await safeFetch(PAGE, {
    headers: jar.size ? { Cookie: cookieHeader(jar) } : {},
    redirect: 'manual',
    tag: TAG,
  });
  const text = res ? await res.text().catch(() => null) : null;
  if (strict) assertNotBlocked(res, text, TAG);
  if (!res || !res.ok || text === null) {
    throw new Error(`${TAG}: calendar page HTTP ${res?.status ?? 'no answer'}`);
  }
  absorbCookies(res, jar);
  return text;
}

async function openSession(strict: boolean): Promise<Session> {
  const jar = new Map<string, string>();
  const html = await getPage(jar, strict);
  const token = tokenOf(html);
  if (!token) throw new Error(`${TAG}: no request token on calendar page`);
  return { cookies: jar, token };
}

async function post(
  s: Session,
  handler: string,
  fields: Record<string, string>,
  strict: boolean,
): Promise<{ status: number; text: string }> {
  const body = new URLSearchParams({ ...fields, __RequestVerificationToken: s.token });
  const res = await safeFetch(`${PAGE}?handler=${handler}`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded',
      Cookie: cookieHeader(s.cookies),
      Origin: ORIGIN,
      Referer: PAGE,
    },
    body: body.toString(),
    redirect: 'manual',
    tag: TAG,
  });
  const text = res ? await res.text().catch(() => null) : null;
  if (strict) assertNotBlocked(res, text, TAG);
  if (!res || text === null || (res.status !== 200 && res.status !== 302)) {
    throw new Error(`${TAG}: ${handler} HTTP ${res?.status ?? 'no answer'}`);
  }
  absorbCookies(res, s.cookies);
  return { status: res.status, text };
}

/**
 * Read the JSON array passed to `ejs.data.DataUtil.parse.isJson(` after the
 * given marker. Returns null when it is absent or unreadable.
 */
export function extractIsJsonArray(html: string, marker: string): unknown[] | null {
  const at = html.indexOf(marker);
  if (at < 0) return null;
  const call = 'ejs.data.DataUtil.parse.isJson(';
  const open = html.indexOf(call, at);
  if (open < 0) return null;
  const start = open + call.length;
  if (html[start] !== '[') return null;
  let depth = 0;
  let inStr = false;
  for (let i = start; i < html.length; i++) {
    const ch = html[i];
    if (inStr) {
      if (ch === '\\') i++;
      else if (ch === '"') inStr = false;
      continue;
    }
    if (ch === '"') inStr = true;
    else if (ch === '[' || ch === '{') depth++;
    else if (ch === ']' || ch === '}') {
      depth--;
      if (depth === 0) {
        try {
          const parsed: unknown = JSON.parse(html.slice(start, i + 1));
          return Array.isArray(parsed) ? parsed : null;
        } catch {
          return null;
        }
      }
    }
  }
  return null;
}

function uprnString(v: unknown): string {
  if (typeof v === 'number' && Number.isFinite(v)) return String(Math.trunc(v));
  if (typeof v === 'string' && /^\d+(\.0+)?$/.test(v.trim())) return v.trim().split('.')[0];
  return '';
}

/** Addresses from the page shown after a postcode search. */
export function parseAddresses(html: string, postcode: string): BinAddress[] {
  if (!/id="SelectedPostcode"/.test(html)) throw new Error(`${TAG}: unexpected calendar page`);
  // An unknown postcode comes back without the address dropdown at all.
  if (!html.includes('new ejs.dropdowns.DropDownList')) return [];
  const rows = extractIsJsonArray(html, 'new ejs.dropdowns.DropDownList');
  if (!rows) throw new Error(`${TAG}: unreadable address list`);
  const out: BinAddress[] = [];
  for (const r of rows as Array<Record<string, unknown>>) {
    const uprn = uprnString(r.UPRN);
    const display = typeof r.Premises === 'string' ? r.Premises.replace(/\s+/g, ' ').trim() : '';
    if (!uprn || !display) continue;
    const pc = typeof r.PostCode === 'string' && r.PostCode.trim() ? normalisePostcode(r.PostCode) : postcode;
    out.push({ uprn, display, postcode: pc });
  }
  return out;
}

function binTypeOf(subject: string): BinCollection['bin_type'] {
  const s = subject.toLowerCase();
  if (/general|refuse|residual|rubbish/.test(s)) return 'general';
  if (/food/.test(s)) return 'food';
  if (/garden/.test(s)) return 'garden';
  if (/glass/.test(s)) return 'glass';
  if (/recycl|paper|card|plastic/.test(s)) return 'recycling';
  return 'other';
}

/** Collections from the Schedule widget's event list; past dates dropped. */
export function parseCollections(html: string, now: Date = new Date()): BinCollection[] {
  if (!html.includes('new ejs.schedule.Schedule')) throw new Error(`${TAG}: no collection schedule on page`);
  const events = extractIsJsonArray(html, 'new ejs.schedule.Schedule');
  if (!events) throw new Error(`${TAG}: unreadable collection schedule`);
  const today = londonDateKey(now);
  const out: BinCollection[] = [];
  for (const e of events as Array<Record<string, unknown>>) {
    const subject = typeof e.Subject === 'string' ? e.Subject.trim() : '';
    const date = typeof e.StartTime === 'string' ? e.StartTime.match(/^(\d{4}-\d{2}-\d{2})/)?.[1] : undefined;
    if (!subject || !date || date < today) continue;
    out.push({
      bin_type: binTypeOf(subject),
      date,
      colour: 'unknown',
      frequency: 'unknown',
      dateSource: 'council',
      notes: subject,
    });
  }
  out.sort((a, b) => a.date.localeCompare(b.date));
  return dedupeCollections(out);
}

export const scottishBordersAdapter: BinAdapter = {
  async lookupAddresses(postcode: string): Promise<BinAddress[]> {
    const pc = normalisePostcode(postcode);
    const s = await openSession(true);
    const r = await post(s, 'SearchPostcode', { SelectedPostcode: pc }, true);
    const html = r.status === 302 ? await getPage(s.cookies, true) : r.text;
    return parseAddresses(html, pc);
  },

  async getCollections(address: BinAddress): Promise<BinCollection[]> {
    const s = await openSession(false);
    const r = await post(
      s,
      'SelectPrem',
      { SelectedPostcode: normalisePostcode(address.postcode), SelectedPremises: address.uprn },
      false,
    );
    const html = r.status === 302 ? await getPage(s.cookies, false) : r.text;
    return parseCollections(html);
  },
};
