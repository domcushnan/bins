/**
 * Bridgend County Borough Council (Pen-y-bont ar Ogwr) bin day adapter.
 * GSS: W06000013
 *
 * Echo/SFS resident-service portal on bridgendportal.azurewebsites.net.
 * An nginx WAF in front of the Azure App Service blocks POST requests
 * that lack a Chrome-like TLS fingerprint (JA3/JA4 filtering); the GET
 * fallback at /property/lookup is broken at the Echo API layer. Native
 * Chrome via Puppeteer is the only working transport.
 *
 * Wired via puppeteerAdapter — the factory owns browser lifecycle;
 * adapter-specific automation lives in the addressAutomation /
 * collectionAutomation callbacks.
 */

import type { Page } from 'puppeteer-core';
import type { BinAddress, BinCollection } from '../types';
import { puppeteerAdapter } from '../factories/puppeteer';
import { dedupeCollections } from '../parsing';

const GSS_CODE = 'W06000013';
const BASE_URL = 'https://bridgendportal.azurewebsites.net/';
const PROPERTY_URL = 'https://bridgendportal.azurewebsites.net/property/';

const TYPE_MAP: Array<[RegExp, BinCollection['bin_type']]> = [
  [/recycl.*food|food.*recycl/i, 'recycling'],
  [/recycl/i, 'recycling'],
  [/food\s*waste|food\s*caddy/i, 'food'],
  [/garden|green\s*waste/i, 'garden'],
  [/glass/i, 'glass'],
  [/clinical|medical/i, 'clinical'],
  [/general|residual|refuse|black|grey|wheelie|rubbish|non.recycl/i, 'general'],
];

function inferBinType(text: string): BinCollection['bin_type'] {
  for (const [re, type] of TYPE_MAP) if (re.test(text)) return type;
  return 'other';
}

const COLOUR_MAP: Array<[RegExp, string]> = [
  [/blue/i, 'blue'],
  [/green/i, 'green'],
  [/brown/i, 'brown'],
  [/black/i, 'black'],
  [/purple/i, 'purple'],
  [/red/i, 'red'],
  [/yellow/i, 'yellow'],
  [/silver|grey|gray/i, 'grey'],
  [/orange/i, 'orange'],
];

function inferColour(text: string): string {
  for (const [re, c] of COLOUR_MAP) if (re.test(text)) return c;
  if (/recycl/i.test(text)) return 'blue';
  if (/food/i.test(text)) return 'brown';
  if (/garden/i.test(text)) return 'green';
  return 'unknown';
}

function inferFrequency(context: string): BinCollection['frequency'] {
  if (/weekly/i.test(context)) return 'weekly';
  if (/fortnightly|every.two.weeks?|2.weekly/i.test(context)) return 'fortnightly';
  if (/monthly|every.month/i.test(context)) return 'monthly';
  return 'unknown';
}

const MONTHS: Record<string, string> = {
  january: '01', february: '02', march: '03', april: '04',
  may: '05', june: '06', july: '07', august: '08',
  september: '09', october: '10', november: '11', december: '12',
};

function parseUkDate(raw: string): string | null {
  const slash = raw.match(/(\d{1,2})\/(\d{1,2})\/(\d{4})/);
  if (slash) return `${slash[3]}-${slash[2].padStart(2, '0')}-${slash[1].padStart(2, '0')}`;
  const word = raw.match(/(\d{1,2})(?:st|nd|rd|th)?\s+([a-zA-Z]+)\s+(\d{4})/i);
  if (word) {
    const mo = MONTHS[word[2].toLowerCase()];
    if (mo) return `${word[3]}-${mo}-${word[1].padStart(2, '0')}`;
  }
  return null;
}

const HEADING_PATTERNS: RegExp[] = [
  /Recycling\s+and\s+Food\s+Waste/i,
  /Kerbside\s+Sort(?:\s+Recycling)?/i,
  /General\s+(?:Rubbish|Refuse|Waste)(?:\s*\/\s*Wheelie\s+[Bb]in)?/i,
  /Wheelie\s+[Bb]in/i,
  /Garden\s+Waste/i,
  /Glass\s+Recycl\w*/i,
  /Clinical\s+Waste/i,
  /Medical\s+Waste/i,
  /Food\s+Waste/i,
  /Bulky\s+Waste/i,
  /Large\s+Item/i,
  /Refuse\s+Collection/i,
  /Recycl\w+/i,
];

function parseCollectionHtml(html: string): BinCollection[] {
  const text = html
    .replace(/<script[^>]*>[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[^>]*>[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&nbsp;/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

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
      const ctxStart = Math.max(0, dm.index - 40);
      const ctxEnd = Math.min(chunkText.length, dm.index + dm[0].length + 40);
      const ctx = `${chunk.heading} ${chunkText.slice(ctxStart, ctxEnd)}`;
      collections.push({
        bin_type: chunk.bin_type,
        date: iso,
        colour: inferColour(ctx),
        frequency: inferFrequency(ctx),
        notes: chunkText.slice(ctxStart, ctxEnd).replace(/\s+/g, ' ').trim().slice(0, 200) || undefined,
      });
    }
  }
  return dedupeCollections(collections);
}

function parseAddressListHtml(html: string, postcode: string): BinAddress[] {
  const addresses: BinAddress[] = [];
  const pc = postcode.trim().toUpperCase();

  const HREF_RE = /href=["']\/property\/(\d+)(?:\/[^"']*)?["'][^>]*>([\s\S]*?)<\/a>/gi;
  let m: RegExpExecArray | null;
  while ((m = HREF_RE.exec(html)) !== null) {
    const uprn = m[1];
    const display = m[2]
      .replace(/<[^>]+>/g, '')
      .replace(/&amp;/g, '&')
      .replace(/&nbsp;/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
    if (uprn && display) addresses.push({ uprn, display, postcode: pc });
  }
  if (addresses.length) return addresses;

  const DATA_RE = /data-(?:uprn|id)=["'](\d+)["'][^>]*>([\s\S]*?)<\/(?:button|li|div)>/gi;
  while ((m = DATA_RE.exec(html)) !== null) {
    const uprn = m[1];
    const display = m[2]
      .replace(/<[^>]+>/g, '')
      .replace(/&amp;/g, '&')
      .replace(/&nbsp;/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
    if (uprn && display) addresses.push({ uprn, display, postcode: pc });
  }
  if (addresses.length) return addresses;

  const SEL_RE = /value=["'](\d+)["'][^>]*>([\s\S]*?)<\/option>/gi;
  while ((m = SEL_RE.exec(html)) !== null) {
    const uprn = m[1];
    if (!uprn || uprn === '0') continue;
    const display = m[2]
      .replace(/<[^>]+>/g, '')
      .replace(/&amp;/g, '&')
      .replace(/&nbsp;/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
    if (display) addresses.push({ uprn, display, postcode: pc });
  }
  return addresses;
}

async function addressAutomation(page: Page, postcode: string): Promise<BinAddress[]> {
  const pc = postcode.trim().toUpperCase();

  await page.goto(BASE_URL, { waitUntil: 'domcontentloaded', timeout: 30000 });
  await new Promise(r => setTimeout(r, 1000));

  const postcodeInput = 'input[type="text"][name="search_property"]';
  await page.waitForSelector(postcodeInput, { timeout: 10000 });
  await page.type(postcodeInput, pc);
  await page.click('button[type="submit"]');

  let domHtml = '';
  for (let i = 0; i < 30; i++) {
    await new Promise(r => setTimeout(r, 500));

    const urlUprn = page.url().match(/\/property\/(\d+)/);
    if (urlUprn) return [{ uprn: urlUprn[1], display: pc, postcode: pc }];

    domHtml = await page.evaluate(() => {
      const el = document.getElementById('results-list') ??
        document.querySelector('.message-area') ??
        document.body;
      return el?.innerHTML ?? '';
    });

    if (/\/property\/\d+/.test(domHtml) || /no\s+(?:properties|results|addresses)/i.test(domHtml)) {
      break;
    }
  }
  return parseAddressListHtml(domHtml, pc);
}

async function collectionAutomation(page: Page, address: BinAddress): Promise<BinCollection[]> {
  const propertyUrl = `${PROPERTY_URL}${address.uprn}/services`;
  let res = await page.goto(propertyUrl, { waitUntil: 'domcontentloaded', timeout: 30000 });

  if (!res || res.status() === 404) {
    res = await page.goto(`${PROPERTY_URL}${address.uprn}`, {
      waitUntil: 'domcontentloaded',
      timeout: 30000,
    });
  }

  await new Promise(r => setTimeout(r, 2000));

  const html = await page.evaluate(() => {
    const serviceEl =
      document.querySelector('.property-services') ??
      document.querySelector('.service-list') ??
      document.querySelector('.collection-info') ??
      document.querySelector('[class*="collection"]') ??
      document.querySelector('[class*="service"]') ??
      document.querySelector('.container') ??
      document.body;
    return serviceEl?.innerHTML ?? document.body.innerHTML;
  });

  if (!html || html.length < 50) return [];
  return parseCollectionHtml(html);
}

export const bridgendAdapter = puppeteerAdapter({
  gss_code: GSS_CODE,
  addressAutomation,
  collectionAutomation,
});

export { GSS_CODE as BRIDGEND_GSS_CODE };
