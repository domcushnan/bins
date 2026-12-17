/**
 * Powys County Council bin day adapter.
 *
 * GOSS CMS BINDAYLOOKUP form on en.powys.gov.uk/binday.
 *
 *   Address: JSONP /apiserver/postcode call (no browser needed), via the
 *            council proxy when configured (Cloudflare challenges cloud
 *            IPs), with the __cb({…}) unwrap. Errors throw.
 *   Collection: GOSS form requires cookie consent + client-side JS to
 *            populate COLLECTIONDATES via AJAX. Must use Puppeteer with
 *            consent cookies pre-set; no straightforward fetch fallback.
 *            Stays hand-rolled.
 */
import type { Browser, Page } from 'puppeteer-core';
import type { BinAdapter } from './base';
import type { BinAddress, BinCollection } from '../types';
import { proxyEndpoint } from '../proxy';
import {
  BROWSER_UA,
  inferBinType,
  inferColour,
  inferFrequency,
  normalisePostcode,
  parseUkDate,
  dedupeCollections,
  safeFetch,
} from '../parsing';

const BASE_URL = 'https://en.powys.gov.uk/binday?ccp=true';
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
    jsonrpc: '2.0',
    id: 1,
    method: 'postcodeSearch',
    params: { postcode },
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
  const unwrapped = trimmed.replace(/^__cb\(/, '').replace(/\);?$/, '');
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
  if (!res?.ok) {
    if (res) console.warn('[PowysAdapter] proxy returned', res.status);
    return null;
  }
  return res.text();
}

async function lookupAddresses(rawPostcode: string): Promise<BinAddress[]> {
  const postcode = normalisePostcode(rawPostcode);
  const url = powysPostcodeUrl(postcode);

  const viaProxy = await fetchViaProxy(url);
  if (viaProxy !== null) {
    try {
      return parsePowysAddresses(viaProxy, postcode);
    } catch (err) {
      console.warn('[PowysAdapter] proxy response unusable, trying direct:', String(err));
    }
  }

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
  return puppeteer.launch({
    args: chromium.args,
    defaultViewport: { width: 1400, height: 900 },
    executablePath: await chromium.executablePath(),
    headless: true,
  });
}

function parseCollectionHtml(html: string): BinCollection[] {
  const text = html
    .replace(/<script[^>]*>[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[^>]*>[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&nbsp;/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  const HEADING_PATTERNS: RegExp[] = [
    /Recycling\s+and\s+Food\s+Waste/i,
    /General\s+Rubbish(?:\s*\/\s*Wheelie\s+[Bb]in)?/i,
    /Wheelie\s+[Bb]in/i,
    /Garden\s+Waste/i,
    /Glass\s+Recycl\w*/i,
    /Clinical\s+Waste/i,
    /Medical\s+Waste/i,
    /Food\s+Waste/i,
    /Bulky\s+Waste/i,
    /Large\s+Item\s+Waste/i,
    /Recycl\w+/i,
  ];

  interface Chunk { start: number; end: number; heading: string; bin_type: BinCollection['bin_type'] }
  const chunks: Chunk[] = [];
  const covered = new Set<number>();

  for (const re of HEADING_PATTERNS) {
    const m = re.exec(text);
    if (!m) continue;
    if ([...Array(m[0].length)].some((_, i) => covered.has(m.index + i))) continue;
    for (let i = 0; i < m[0].length; i++) covered.add(m.index + i);
    chunks.push({
      start: m.index,
      end: m.index + m[0].length,
      heading: m[0],
      bin_type: inferBinType(m[0]),
    });
  }
  chunks.sort((a, b) => a.start - b.start);

  const DATE_RE =
    /(?:(?:Mon|Tue|Wed|Thu|Fri|Sat|Sun)\w*\s+)?(\d{1,2})(?:st|nd|rd|th)?\s+(?:January|February|March|April|May|June|July|August|September|October|November|December)\s+\d{4}|\b\d{1,2}\/\d{1,2}\/\d{4}\b/gi;

  if (chunks.length === 0) {
    const collections: BinCollection[] = [];
    let m: RegExpExecArray | null;
    while ((m = DATE_RE.exec(text)) !== null) {
      const iso = parseUkDate(m[0]);
      if (!iso) continue;
      const ctx = text.slice(Math.max(0, m.index - 400), m.index + m[0].length + 60);
      collections.push({
        bin_type: inferBinType(ctx),
        date: iso,
        colour: inferColour(ctx),
        frequency: inferFrequency(ctx),
        notes: ctx.replace(/\s+/g, ' ').trim().slice(0, 200) || undefined,
      });
    }
    return dedupeCollections(collections);
  }

  const collections: BinCollection[] = [];
  for (let i = 0; i < chunks.length; i++) {
    const chunk = chunks[i];
    const nextStart = i + 1 < chunks.length ? chunks[i + 1].start : text.length;
    const chunkText = text.slice(chunk.start, nextStart);

    DATE_RE.lastIndex = 0;
    let dm: RegExpExecArray | null;
    while ((dm = DATE_RE.exec(chunkText)) !== null) {
      const iso = parseUkDate(dm[0]);
      if (!iso) continue;
      const ctxStart = Math.max(0, dm.index - 30);
      const ctxEnd = Math.min(chunkText.length, dm.index + dm[0].length + 30);
      const context = `${chunk.heading} ${chunkText.slice(ctxStart, ctxEnd)}`;
      collections.push({
        bin_type: chunk.bin_type,
        date: iso,
        colour: inferColour(context),
        frequency: inferFrequency(context),
        notes: chunkText.slice(ctxStart, ctxEnd).replace(/\s+/g, ' ').trim().slice(0, 200) || undefined,
      });
    }
  }
  return dedupeCollections(collections);
}

export const powysAdapter: BinAdapter = {
  lookupAddresses,
  async getCollections(address: BinAddress): Promise<BinCollection[]> {
    let browser: Browser | null = null;
    try {
      browser = await launchBrowser();
      const page: Page = await browser.newPage();

      await page.setCookie(
        { name: 'gi_consent_saved', value: '-1425284887', domain: 'en.powys.gov.uk', path: '/', secure: true, httpOnly: true },
        { name: 'gi_consent_analytics', value: 'true', domain: 'en.powys.gov.uk', path: '/', secure: false, httpOnly: false },
      );

      await page.goto(BASE_URL, { waitUntil: 'domcontentloaded', timeout: 30000 });
      await new Promise(r => setTimeout(r, 1500));

      const postcodeInput = '#BINDAYLOOKUP_ADDRESSLOOKUP_ADDRESSLOOKUPPOSTCODE';
      await page.waitForSelector(postcodeInput, { timeout: 10000 });

      await page.type(postcodeInput, address.postcode);
      await page.click('#BINDAYLOOKUP_ADDRESSLOOKUP_ADDRESSLOOKUPSEARCH');

      const addressSel = '#BINDAYLOOKUP_ADDRESSLOOKUP_ADDRESSLOOKUPADDRESS';
      let uprnSelected = false;
      try {
        await page.waitForFunction(
          (sel: string) => {
            const el = document.querySelector(sel) as HTMLSelectElement | null;
            return el && el.options.length > 1;
          },
          { timeout: 15000 },
          addressSel,
        );
        const opts = await page.evaluate((sel: string, displayAddress: string) => {
          const el = document.querySelector(sel) as HTMLSelectElement | null;
          if (!el) return false;
          const normalise = (s: string) => s.toUpperCase().replace(/[,.\s]+/g, ' ').trim().slice(0, 20);
          const target = normalise(displayAddress);
          const opt = Array.from(el.options).find(o => normalise(o.text).startsWith(target.slice(0, 10)));
          if (opt) {
            el.value = opt.value;
            el.dispatchEvent(new Event('change', { bubbles: true }));
            return opt.value;
          }
          if (el.options.length > 1) {
            el.selectedIndex = 1;
            el.dispatchEvent(new Event('change', { bubbles: true }));
            return el.options[1].value;
          }
          return false;
        }, addressSel, address.display);
        uprnSelected = !!opts;
      } catch { /* fall through to UPRN injection */ }

      if (!uprnSelected) {
        await page.evaluate(
          (uprn: string, postalAddress: string, postcode: string) => {
            const setVal = (id: string, val: string) => {
              const el = document.getElementById(id) as HTMLInputElement | null;
              if (el) { el.value = val; el.dispatchEvent(new Event('input', { bubbles: true })); }
            };
            setVal('BINDAYLOOKUP_ADDRESSLOOKUP_UPRN', uprn);
            setVal('BINDAYLOOKUP_ADDRESSLOOKUP_POSTALADDRESS', postalAddress);
            setVal('BINDAYLOOKUP_ADDRESSLOOKUP_ADDRESSLOOKUPPOSTCODE', postcode);

            const sel = document.getElementById('BINDAYLOOKUP_ADDRESSLOOKUP_ADDRESSLOOKUPADDRESS') as HTMLSelectElement | null;
            if (sel) {
              const opt = document.createElement('option');
              opt.value = uprn;
              opt.text = postalAddress;
              opt.selected = true;
              sel.appendChild(opt);
              sel.dispatchEvent(new Event('change', { bubbles: true }));
            }

            const next = document.getElementById('BINDAYLOOKUP_ADDRESSLOOKUP_ADDRESSLOOKUPBUTTONS_NEXT') as HTMLButtonElement | null;
            if (next) {
              next.style.display = '';
              next.style.visibility = 'visible';
              next.removeAttribute('disabled');
            }
          },
          address.uprn,
          address.display,
          address.postcode,
        );
      }

      await new Promise(r => setTimeout(r, 500));

      const nextBtn = '#BINDAYLOOKUP_ADDRESSLOOKUP_ADDRESSLOOKUPBUTTONS_NEXT';
      await page.waitForSelector(nextBtn, { timeout: 5000 });
      await page.click(nextBtn);

      try {
        await page.waitForSelector('[id*="COLLECTIONDATES"]', { timeout: 25000 });
      } catch { /* grab body anyway */ }
      await new Promise(r => setTimeout(r, 1500));

      const html = await page.evaluate(() => {
        const el =
          document.querySelector('#BINDAYLOOKUP_COLLECTIONDATES_COLLECTIONDATES_OUTER') ??
          document.querySelector('[id*="COLLECTIONDATES_OUTER"]') ??
          document.querySelector('[id*="COLLECTIONDATES"]') ??
          document.body;
        return el.innerHTML;
      });

      return parseCollectionHtml(html);
    } catch (err) {
      console.error('[PowysAdapter] getCollections error:', String(err));
      return [];
    } finally {
      if (browser) await browser.close();
    }
  },
};

export { GSS_CODE as POWYS_GSS_CODE };
