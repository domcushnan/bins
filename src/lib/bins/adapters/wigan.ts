/**
 * Wigan Council bin day adapter.
 * GSS: E08000010
 *
 * Wigan uses an ASP.NET WebForms application at:
 *   https://apps.wigan.gov.uk/MyNeighbourhood/
 *
 * The application is server-rendered — bin data is included in the page HTML
 * after session state is established via a 3-step flow.
 *
 * Flow:
 *   1. GET https://apps.wigan.gov.uk/MyNeighbourhood/Search.aspx
 *      Establishes a session cookie + extracts __VIEWSTATE, __EVENTVALIDATION.
 *
 *   2. POST postcode to the same URL with the tokens → returns HTML with
 *      an address dropdown. Option values used to be "UPRN<digits>"; they
 *      are now the bare 12-digit zero-padded UPRN, and must be echoed back
 *      exactly in step 3 (sending the old "UPRN" form now gives HTTP 500).
 *
 *   3. POST the selected address (via __doPostBack on lstAddresses) with
 *      fresh tokens from step 2 → 302 redirect to MyArea.aspx.
 *
 *   4. GET the redirect target (MyArea.aspx) → parse bin containers:
 *      <div id="ContentPlaceHolder1_BlackBinContainer" ...>
 *        <h2>Black Bin</h2>
 *        <span class='bin-date-number'>13</span>   (single-quoted attrs)
 *        <span class='bin-date-month'>May</span>
 *        <span class='bin-date-year'>2026</span>
 *      A property with no calendar shows a "no calendar data" paragraph
 *      instead, which yields no collections.
 *
 * All fetch-based — no Puppeteer required.
 */

import { dedupeCollections } from '../parsing';
import type { BinAddress,BinCollection } from '../types';
import { inferBinType,inferColour } from './_verint-gm';
import type { BinAdapter } from './base';

const GSS_CODE = 'E08000010';
const BASE_URL = 'https://apps.wigan.gov.uk/MyNeighbourhood';
const SEARCH_URL = `${BASE_URL}/Search.aspx`;

const BROWSER_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 ' +
  '(KHTML, like Gecko) Chrome/134.0.0.0 Safari/537.36';

const MONTHS: Record<string, string> = {
  january: '01', february: '02', march: '03', april: '04',
  may: '05', june: '06', july: '07', august: '08',
  september: '09', october: '10', november: '11', december: '12',
  jan: '01', feb: '02', mar: '03', apr: '04',
  jun: '06', jul: '07', aug: '08',
  sep: '09', oct: '10', nov: '11', dec: '12',
};

// ── Session helpers ───────────────────────────────────────────────────────────

function decodeEntities(s: string): string {
  return s
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCharCode(parseInt(n, 16)))
    .replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'")
    .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&nbsp;/g, ' ');
}



function extractTokens(html: string): { viewState: string; viewStateGenerator: string; eventValidation: string } {
  const vs = html.match(/id="__VIEWSTATE" value="([^"]+)"/)?.[1] ?? '';
  const vsg = html.match(/id="__VIEWSTATEGENERATOR" value="([^"]+)"/)?.[1] ?? '';
  const ev = html.match(/id="__EVENTVALIDATION" value="([^"]+)"/)?.[1] ?? '';
  return { viewState: vs, viewStateGenerator: vsg, eventValidation: ev };
}

function extractCookies(headers: Headers): string {
  const setCookies = headers.getSetCookie?.() ?? [];
  return setCookies.map(c => c.split(';')[0]).join('; ');
}

// ── Address lookup ────────────────────────────────────────────────────────────

export async function lookupAddresses(postcode: string): Promise<BinAddress[]> {
  const pc = postcode.trim().toUpperCase().replace(/\s+/, ' ');

  // Step 1: GET Search.aspx for session cookie + tokens
  let step1Html = '';
  let cookies = '';
  try {
    const res = await fetch(SEARCH_URL, {
      headers: { 'User-Agent': BROWSER_UA, 'Accept': 'text/html,application/xhtml+xml' },
      redirect: 'follow',
    });
    if (!res.ok) return [];
    step1Html = await res.text();
    cookies = extractCookies(res.headers);
  } catch (err) {
    console.error('[WiganAdapter] step1 error:', String(err));
    return [];
  }

  const tokens1 = extractTokens(step1Html);
  if (!tokens1.viewState) return [];

  // Step 2: POST postcode
  const body2 = new URLSearchParams({
    '__VIEWSTATE': tokens1.viewState,
    '__VIEWSTATEGENERATOR': tokens1.viewStateGenerator,
    '__EVENTVALIDATION': tokens1.eventValidation,
    'ctl00$ContentPlaceHolder1$txtPostcode': pc,
    'ctl00$ContentPlaceHolder1$btnPostcodeSearch': 'Search',
  });

  let step2Html = '';
  try {
    const res = await fetch(SEARCH_URL, {
      method: 'POST',
      headers: {
        'User-Agent': BROWSER_UA,
        'Content-Type': 'application/x-www-form-urlencoded',
        'Referer': SEARCH_URL,
        'Origin': 'https://apps.wigan.gov.uk',
        ...(cookies ? { 'Cookie': cookies } : {}),
      },
      body: body2.toString(),
      redirect: 'follow',
    });
    if (!res.ok) return [];
    step2Html = await res.text();
    const newCookies = extractCookies(res.headers);
    if (newCookies) cookies = newCookies;
  } catch (err) {
    console.error('[WiganAdapter] step2 error:', String(err));
    return [];
  }

  if (!step2Html) return [];

  // Extract addresses from dropdown
  const addresses: BinAddress[] = [];
  // Option values were "UPRN<digits>"; they are now bare zero-padded digits.
  const optRe = /<option[^>]+value=["'](UPRN\d+|\d{8,})["'][^>]*>([\s\S]*?)<\/option>/gi;
  let m: RegExpExecArray | null;
  while ((m = optRe.exec(step2Html)) !== null) {
    const val = m[1].trim();
    const display = decodeEntities(m[2].replace(/<[^>]+>/g, '')).replace(/\s+/g, ' ').trim();
    if (!val || !display || /please select/i.test(display)) continue;
    // Extract numeric UPRN
    const uprnNum = val.replace(/[^0-9]/g, '');
    if (uprnNum) {
      addresses.push({ uprn: uprnNum, display, postcode: pc });
    }
  }

  return addresses;
}

/**
 * Find the lstAddresses <option> value for a UPRN, whatever its current
 * format ("UPRN100…", "000012345678", "12345678"). Falls back to the
 * 12-digit zero-padded form the site uses now.
 */
export function findOptionValue(html: string, uprn: string): string {
  const want = uprn.replace(/\D/g, '').replace(/^0+/, '');
  if (!want) return '';
  const optRe = /<option[^>]*value=["']([^"']+)["']/gi;
  let m: RegExpExecArray | null;
  while ((m = optRe.exec(html)) !== null) {
    if (m[1].replace(/\D/g, '').replace(/^0+/, '') === want) return m[1];
  }
  return want.padStart(12, '0');
}

// ── Collection page parsing ───────────────────────────────────────────────────

export function parseMyAreaHtml(html: string, now: Date = new Date()): BinCollection[] {
  const collections: BinCollection[] = [];
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/London' }).format(now);

  // Each bin container: <div id="ContentPlaceHolder1_{Colour}BinContainer" class="... {Colour}Bin">
  //   <h2>{Colour} Bin</h2>
  //   <span class="bin-date-number">13</span>
  //   <span class="bin-date-month">May</span>
  //   <span class="bin-date-year">2026</span>
  const containerRe = /<div[^>]+id="ContentPlaceHolder1_\w+BinContainer"[^>]*>([\s\S]*?)(?=<div[^>]+id="ContentPlaceHolder1_\w*(?:BinContainer|BinActions)"|$)/gi;
  let cm: RegExpExecArray | null;

  while ((cm = containerRe.exec(html)) !== null) {
    const block = cm[1];

    // Get bin name from h2
    const h2M = block.match(/<h2[^>]*>([\s\S]*?)<\/h2>/i);
    const rawType = h2M ? h2M[1].replace(/<[^>]+>/g, '').trim() : '';
    if (!rawType) continue;

    const bin_type = inferBinType(rawType);
    const colour = inferColour(rawType);

    // Extract all dates: number + month + year
    // Attributes are single-quoted on the live page (class='bin-date-number').
    const numRe = /<span[^>]+class=["'][^"']*bin-date-number[^"']*["'][^>]*>\s*(\d+)\s*<\/span>/gi;
    const monRe = /<span[^>]+class=["'][^"']*bin-date-month[^"']*["'][^>]*>\s*([A-Za-z]+)\s*<\/span>/gi;
    const yrRe = /<span[^>]+class=["'][^"']*bin-date-year[^"']*["'][^>]*>\s*(\d{4})\s*<\/span>/gi;

    const nums: string[] = [];
    const mons: string[] = [];
    const yrs: string[] = [];

    let nr: RegExpExecArray | null;
    while ((nr = numRe.exec(block)) !== null) nums.push(nr[1]);
    while ((nr = monRe.exec(block)) !== null) mons.push(nr[1]);
    while ((nr = yrRe.exec(block)) !== null) yrs.push(nr[1]);

    for (let i = 0; i < Math.min(nums.length, mons.length, yrs.length); i++) {
      const mo = MONTHS[mons[i].toLowerCase()];
      if (!mo) continue;
      const iso = `${yrs[i]}-${mo}-${nums[i].padStart(2, '0')}`;
      if (iso < today) continue;
      collections.push({
        bin_type,
        date: iso,
        colour,
        frequency: 'fortnightly',
        notes: rawType,
      });
    }
  }

  return dedupeCollections(collections);
}

// ── Collection lookup ─────────────────────────────────────────────────────────

export async function getCollections(address: BinAddress): Promise<BinCollection[]> {
  const pc = address.postcode.trim().toUpperCase();

  // Step 1: GET Search.aspx
  let step1Html = '';
  let cookies = '';
  try {
    const res = await fetch(SEARCH_URL, {
      headers: { 'User-Agent': BROWSER_UA, 'Accept': 'text/html,application/xhtml+xml' },
      redirect: 'follow',
    });
    if (!res.ok) return [];
    step1Html = await res.text();
    cookies = extractCookies(res.headers);
  } catch (err) {
    console.error('[WiganAdapter] collections step1 error:', String(err));
    return [];
  }

  const tokens1 = extractTokens(step1Html);
  if (!tokens1.viewState) return [];

  // Step 2: POST postcode
  const body2 = new URLSearchParams({
    '__VIEWSTATE': tokens1.viewState,
    '__VIEWSTATEGENERATOR': tokens1.viewStateGenerator,
    '__EVENTVALIDATION': tokens1.eventValidation,
    'ctl00$ContentPlaceHolder1$txtPostcode': pc,
    'ctl00$ContentPlaceHolder1$btnPostcodeSearch': 'Search',
  });

  let step2Html = '';
  try {
    const res = await fetch(SEARCH_URL, {
      method: 'POST',
      headers: {
        'User-Agent': BROWSER_UA,
        'Content-Type': 'application/x-www-form-urlencoded',
        'Referer': SEARCH_URL,
        'Origin': 'https://apps.wigan.gov.uk',
        ...(cookies ? { 'Cookie': cookies } : {}),
      },
      body: body2.toString(),
      redirect: 'follow',
    });
    if (!res.ok) return [];
    step2Html = await res.text();
    const nc = extractCookies(res.headers);
    if (nc) cookies = nc;
  } catch (err) {
    console.error('[WiganAdapter] collections step2 error:', String(err));
    return [];
  }

  const tokens2 = extractTokens(step2Html);
  if (!tokens2.viewState) return [];

  // Step 3: POST address selection → redirects to MyArea.aspx.
  // The option value must be echoed back exactly (EventValidation checks it).
  // It used to be "UPRN<digits>"; it is now the bare 12-digit zero-padded UPRN.
  const uprnVal = findOptionValue(step2Html, address.uprn);
  if (!uprnVal) return [];
  const body3 = new URLSearchParams({
    '__VIEWSTATE': tokens2.viewState,
    '__VIEWSTATEGENERATOR': tokens2.viewStateGenerator,
    '__EVENTVALIDATION': tokens2.eventValidation,
    '__EVENTTARGET': 'ctl00$ContentPlaceHolder1$lstAddresses',
    '__EVENTARGUMENT': '',
    'ctl00$ContentPlaceHolder1$txtPostcode': pc,
    'ctl00$ContentPlaceHolder1$lstAddresses': uprnVal,
  });

  let myAreaHtml = '';
  try {
    const res = await fetch(SEARCH_URL, {
      method: 'POST',
      headers: {
        'User-Agent': BROWSER_UA,
        'Content-Type': 'application/x-www-form-urlencoded',
        'Referer': SEARCH_URL,
        'Origin': 'https://apps.wigan.gov.uk',
        ...(cookies ? { 'Cookie': cookies } : {}),
      },
      body: body3.toString(),
      redirect: 'follow',
    });
    if (!res.ok) return [];
    myAreaHtml = await res.text();
  } catch (err) {
    console.error('[WiganAdapter] collections step3 error:', String(err));
    return [];
  }

  if (!myAreaHtml) return [];
  return parseMyAreaHtml(myAreaHtml);
}

// ── Adapter export ────────────────────────────────────────────────────────────

export const wiganAdapter: BinAdapter = { lookupAddresses, getCollections };
export { GSS_CODE as WIGAN_GSS_CODE };
