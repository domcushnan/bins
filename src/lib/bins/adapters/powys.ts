/** GOSS postcodeSearch JSONP, followed by a session-bound HTML form. */
import { localLookup } from '../local';
import type { Browser, Page } from 'puppeteer-core';
import type { BinAdapter } from './base';
import type { BinAddress, BinCollection } from '../types';
import { proxyEndpoint } from '../proxy';
import {
  BROWSER_UA,
  normalisePostcode,
  parseUkDate,
  dedupeCollections,
  safeFetch,
} from '../parsing';

const BASE_URL = 'https://en.powys.gov.uk/binday';
const POSTCODE_API = 'https://en.powys.gov.uk/apiserver/postcode';
const GSS_CODE = 'W06000023';

interface GossAddress { udprn: string; postalAddress: string; postcode: string }
interface GossResponse { result: GossAddress[] | { error: { message: string } } }

// Powys sits behind a Cloudflare bot challenge that answers cloud IP ranges
// (including Vercel's) with a 403 "Just a moment..." page. Address lookups
// go through the council proxy when one is configured, then fall back to a
// direct fetch, which works from home and office connections.
const POWYS_HEADERS = {
  'User-Agent': BROWSER_UA,
  'Accept': 'application/javascript, application/json, */*',
  'Referer': 'https://en.powys.gov.uk/binday',
};

export function powysPostcodeUrl(postcode: string): string {
  const jsonrpc = JSON.stringify({
    id: 1,
    method: 'postcodeSearch',
    params: { provider: '', postcode },
  });
  return `${POSTCODE_API}?jsonrpc=${encodeURIComponent(jsonrpc)}&callback=__cb`;
}

/**
 * Parse the JSONP body of a postcodeSearch call. Returns [] only when the
 * council genuinely lists no addresses; anything else (challenge page,
 * malformed body, an error result) throws so the user sees "lookup failed"
 * rather than "no addresses".
 */
export function parsePowysAddresses(body: string, postcode: string): BinAddress[] {
  const trimmed = body.trim();
  if (/^<!DOCTYPE|^<html/i.test(trimmed)) {
    throw new Error('Powys postcode lookup returned an HTML page (likely a bot challenge)');
  }
  const unwrapped = trimmed.replace(/^[a-zA-Z_$][\w$]*\(/, '').replace(/\);?$/, '');
  let data: GossResponse;
  try {
    data = JSON.parse(unwrapped) as GossResponse;
  } catch {
    throw new Error('Powys postcode lookup returned an unreadable response');
  }
  const result = data?.result;
  if (!Array.isArray(result)) {
    const message =
      result && typeof result === 'object' && 'error' in result
        ? result.error?.message
        : undefined;
    throw new Error(`Powys postcode lookup error: ${message ?? 'no result'}`);
  }
  return result.map(r => ({
    uprn: r.udprn,
    display: r.postalAddress,
    postcode: r.postcode || postcode,
  }));
}

async function fetchViaProxy(url: string): Promise<string | null> {
  const proxy = proxyEndpoint('council-proxy');
  if (!proxy) return null;
  const res = await safeFetch(proxy.url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Authorization': `Bearer ${proxy.key}`,
    },
    body: JSON.stringify({ url, headers: POWYS_HEADERS }),
    tag: 'PowysAdapter:proxy',
  });
  if (res && [401,403,429].includes(res.status)) throw new Error('Powys lookup unavailable');
  if (!res?.ok) {
    if (res) console.warn('[PowysAdapter] proxy returned', res.status);
    return null;
  }
  return res.text();
}

async function lookupAddresses(rawPostcode: string): Promise<BinAddress[]> {
  const postcode = normalisePostcode(rawPostcode);
  if (localLookup()) return withForm(postcode, async (_, rows) => rows);
  const url = powysPostcodeUrl(postcode);

  const viaProxy = await fetchViaProxy(url);
  if (viaProxy !== null) return parsePowysAddresses(viaProxy, postcode);

  const res = await safeFetch(url, { headers: POWYS_HEADERS, tag: 'PowysAdapter' });
  if (!res) throw new Error('Powys postcode lookup could not connect');
  const body = await res.text();
  if (!res.ok) {
    const challenge = /Just a moment/i.test(body) ? ' (bot challenge)' : '';
    throw new Error(`Powys postcode lookup HTTP ${res.status}${challenge}`);
  }
  return parsePowysAddresses(body, postcode);
}

async function launchBrowser(): Promise<Browser> {
  const chromium = (await import('@sparticuz/chromium')).default;
  const puppeteer = (await import('puppeteer-core')).default;
  if (localLookup()) return puppeteer.launch({ channel: 'chrome', headless: process.env.BINS_BACKGROUND === '1' });
  return puppeteer.launch({
    args: chromium.args,
    defaultViewport: { width: 1400, height: 900 },
    executablePath: await chromium.executablePath(),
    headless: true,
  });
}

const prefix = '#BINDAYLOOKUP_ADDRESSLOOKUP_ADDRESSLOOKUP';

async function withForm<T>(postcode: string, read: (page: Page, rows: BinAddress[]) => Promise<T>) {
  const browser = await launchBrowser();
  try {
    const page = await browser.newPage();
    page.setDefaultTimeout(15000);
    const start = await page.goto(BASE_URL, { waitUntil: 'load' });
    if (!start?.ok()) throw new Error('Powys form unavailable');
    const reject = await page.$('::-p-aria(Reject all[role="button"])') ??
      await page.$('#cookie-consent-form ::-p-text(Reject all)');
    if (reject) await reject.click();
    if (reject) await page.waitForSelector('#cookie-consent-form',{hidden:true});
    await page.waitForSelector(prefix + 'POSTCODE', { visible: true });
    await page.type(prefix + 'POSTCODE', postcode);
    const [response] = await Promise.all([
      page.waitForResponse(r => r.url().startsWith(POSTCODE_API + '?')),
      page.click(prefix + 'SEARCH'),
    ]);
    if (!response.ok()) throw new Error('Powys address service unavailable');
    const rows = parsePowysAddresses(await response.text(), postcode);
    return await read(page, rows);
  } finally {
    await browser.close();
  }
}

export function parsePowysDates(text: string): BinCollection[] {
  const collections: BinCollection[] = [];
  let heading = '';
  for (const line of text.split(/\n/).map(s => s.trim())) {
    if (/^(General Rubbish|Purple Bags?|Recycling and Food Waste|Garden Waste|Bulky Waste)/i.test(line)) {
      heading = line;
      continue;
    }
    const match = line.match(/\b\d{1,2}(?:st|nd|rd|th)?\s+[a-z]+\s+\d{4}\b/i);
    if (!match || !heading || /^Bulky/i.test(heading)) continue;
    const date = parseUkDate(match[0]);
    if (!date) continue;
    const types: BinCollection['bin_type'][] = /^Recycling/i.test(heading)
      ? ['recycling', 'food'] : [/^Garden/i.test(heading) ? 'garden' : 'general'];
    for (const bin_type of types) {
      collections.push({ bin_type, date, colour: '', frequency: bin_type === 'food' || bin_type === 'recycling'
        ? 'weekly' : 'unknown', notes: heading });
    }
  }
  return dedupeCollections(collections).sort((a,b) => a.date.localeCompare(b.date));
}

export function powysOption(rows: BinAddress[], address: BinAddress) {
  const i = rows.findIndex(row => row.uprn === address.uprn &&
    normalisePostcode(row.postcode) === normalisePostcode(address.postcode));
  if (i < 0) throw new Error('Property not offered at this postcode');
  return String(i);
}

export const powysAdapter: BinAdapter = {
  lookupAddresses,
  async getCollections(address) {
    return withForm(normalisePostcode(address.postcode), async (page, rows) => {
      const option = powysOption(rows, address);
      await page.waitForSelector(prefix + 'ADDRESS option[value="' + option + '"]');
      await page.select(prefix + 'ADDRESS', option);
      // Re-check the form's own value after the native change handler runs.
      await page.waitForFunction((id: string) =>
        document.querySelector<HTMLInputElement>('[name="BINDAYLOOKUP_ADDRESSLOOKUP_UPRN"]')?.value === id,
        { timeout: 3000 }, address.uprn);
      const next = await page.waitForSelector('#BINDAYLOOKUP_ADDRESSLOOKUP_ADDRESSLOOKUPBUTTONS_NEXT', { visible: true });
      if (!next) throw new Error('Missing next button');
      const [result] = await Promise.all([page.waitForNavigation({ waitUntil: 'load' }), next.click()]);
      if (!result?.ok()) throw new Error('Powys form submission failed');
      const body = await page.$eval('#BINDAYLOOKUP_FORM', el => (el as HTMLElement).innerText);
      if (!/Lookup Another Address/i.test(body)) throw new Error('Unexpected Powys result');
      return parsePowysDates(body);
    });
  },
};

export { GSS_CODE as POWYS_GSS_CODE };
