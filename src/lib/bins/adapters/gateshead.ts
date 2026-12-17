/**
 * Gateshead Council bin day adapter.
 * GSS: E08000037
 *
 * The bin collection checker (council-built form-builder at
 * /article/3150) lives behind Cloudflare's "managed challenge" — direct
 * fetches return HTTP 403 (`cf-mitigated: challenge`), and the Supabase
 * council-proxy (Deno Deploy egress) now also gets the JS challenge HTML
 * back instead of the form. Headless Chromium passes the challenge in
 * the normal way, so we drive the form via puppeteerAdapter.
 *
 * Flow per page (replicated by addressAutomation / collectionAutomation):
 *   1. GET /article/3150 → form with hidden tokens
 *      (BINCOLLECTIONCHECKER_PAGESESSIONID/SESSIONID/NONCE).
 *   2. Type postcode, click "Find address" → address dropdown populated.
 *   3. Pick UPRN, click NEXTBUTTON → response page contains
 *        var BINCOLLECTIONCHECKERFormData = "<base64-JSON>";
 *      decoded JSON's HOUSEHOLDCOLLECTIONS_1.DISPLAYHOUSEHOLD is a
 *      month-grouped HTML table of (day, bin-type) rows.
 *
 * Note: Puppeteer can't run on macOS in this repo (`spawn ENOEXEC`); the
 * adapter only executes on Vercel where @sparticuz/chromium is wired up.
 */

import type { Page } from 'puppeteer-core';
import type { BinAddress, BinCollection } from '../types';
import { puppeteerAdapter } from '../factories/puppeteer';
import { dedupeCollections } from '../parsing';

export const GATESHEAD_GSS_CODE = 'E08000037';

const CHECKER_URL =
  'https://www.gateshead.gov.uk/article/3150/Bin-collection-day-checker';

const BIN_TYPE_MAP: Array<[RegExp, BinCollection['bin_type']]> = [
  [/recycl/i, 'recycling'],
  [/garden|green\s*waste/i, 'garden'],
  [/food/i, 'food'],
  [/glass/i, 'glass'],
  [/clinical|medical/i, 'clinical'],
  [/general|refuse|rubbish|residual|black|grey|gray|domestic/i, 'general'],
];

const COLOUR_MAP: Array<[RegExp, string]> = [
  [/black/i, 'black'],
  [/blue|recycl/i, 'blue'],
  [/green/i, 'green'],
  [/brown/i, 'brown'],
  [/grey|gray/i, 'grey'],
];

function inferBinType(t: string): BinCollection['bin_type'] {
  for (const [re, type] of BIN_TYPE_MAP) if (re.test(t)) return type;
  return 'other';
}

function inferColour(t: string): string {
  for (const [re, c] of COLOUR_MAP) if (re.test(t)) return c;
  return 'unknown';
}

const MONTHS: Record<string, string> = {
  january: '01', february: '02', march: '03', april: '04',
  may: '05', june: '06', july: '07', august: '08',
  september: '09', october: '10', november: '11', december: '12',
  jan: '01', feb: '02', mar: '03', apr: '04',
  jun: '06', jul: '07', aug: '08',
  sep: '09', oct: '10', nov: '11', dec: '12',
};

function parseDate(day: string, month: string, year: number): string | null {
  const d = day.replace(/\D/g, '');
  const moNum = MONTHS[month.toLowerCase()];
  return moNum && d ? `${year}-${moNum}-${d.padStart(2, '0')}` : null;
}

/** Parse the inner DISPLAYHOUSEHOLD table HTML into BinCollection[]. */
function parseGatesheadHtml(html: string): BinCollection[] {
  const collections: BinCollection[] = [];
  let currentMonth = '';
  let currentYear = new Date().getFullYear();

  const rowRe = /<tr[^>]*>([\s\S]*?)<\/tr>/gi;
  let row: RegExpExecArray | null;
  while ((row = rowRe.exec(html)) !== null) {
    const rowHtml = row[1];

    const thMatch = rowHtml.match(/<th[^>]*colspan[^>]*>([\s\S]*?)<\/th>/i);
    if (thMatch) {
      const headerText = thMatch[1].replace(/<[^>]+>/g, '').trim();
      const hm = headerText.match(/([A-Za-z]+)\s*(\d{4})?/);
      if (hm) {
        currentMonth = hm[1];
        if (hm[2]) currentYear = parseInt(hm[2], 10);
      }
      continue;
    }

    const cells: string[] = [];
    const tdRe = /<td[^>]*>([\s\S]*?)<\/td>/gi;
    let td: RegExpExecArray | null;
    while ((td = tdRe.exec(rowHtml)) !== null) {
      cells.push(td[1].replace(/<[^>]+>/g, '').trim());
    }
    if (cells.length < 2 || !currentMonth) continue;

    const dayNum = cells[0].replace(/\D/g, '');
    if (!dayNum) continue;
    const iso = parseDate(dayNum, currentMonth, currentYear);
    if (!iso) continue;

    for (let i = 1; i < cells.length; i++) {
      const rawType = cells[i].replace(/\s*-?\s*DAY CHANGE\s*$/i, '').trim();
      if (!rawType || rawType.length < 2) continue;
      if (/^(monday|tuesday|wednesday|thursday|friday|saturday|sunday)$/i.test(rawType)) continue;

      collections.push({
        bin_type: inferBinType(rawType),
        date: iso,
        colour: inferColour(rawType),
        frequency: 'fortnightly',
        notes: rawType,
      });
    }
  }
  return dedupeCollections(collections);
}

const BROWSER_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 ' +
  '(KHTML, like Gecko) Chrome/134.0.0.0 Safari/537.36';

const POSTCODE_INPUT = 'input[name="BINCOLLECTIONCHECKER_ADDRESSSEARCH_ADDRESSLOOKUPPOSTCODE"]';
const FIND_BUTTON = 'input[name="BINCOLLECTIONCHECKER_ADDRESSSEARCH_ADDRESSLOOKUPSEARCH"]';
const ADDRESS_SELECT = 'select[name="BINCOLLECTIONCHECKER_ADDRESSSEARCH_UPRN"]';
const NEXT_BUTTON = 'input[name="BINCOLLECTIONCHECKER_ADDRESSSEARCH_NEXTBUTTON"]';

/** Wait through Cloudflare's "Just a moment…" interstitial if present. */
async function passCloudflare(page: Page): Promise<void> {
  await page.goto(CHECKER_URL, { waitUntil: 'domcontentloaded', timeout: 30000 });
  // If the body is the JS-challenge page, wait for the redirect to land us on
  // the real form (the form's postcode input is the canary).
  try {
    await page.waitForSelector(POSTCODE_INPUT, { timeout: 25000 });
  } catch {
    // One more nudge — challenge sometimes needs a soft reload.
    await page.reload({ waitUntil: 'domcontentloaded', timeout: 30000 }).catch(() => undefined);
    await page.waitForSelector(POSTCODE_INPUT, { timeout: 25000 }).catch(() => undefined);
  }
}

async function submitPostcode(page: Page, postcode: string): Promise<boolean> {
  try {
    await page.click(POSTCODE_INPUT, { count: 3 });
    await page.type(POSTCODE_INPUT, postcode.trim().toUpperCase());
    await page.click(FIND_BUTTON);

    await page.waitForFunction(
      (sel: string) => {
        const el = document.querySelector(sel) as HTMLSelectElement | null;
        return el !== null && el.options.length > 1;
      },
      { timeout: 20000 },
      ADDRESS_SELECT,
    );
    return true;
  } catch {
    return false;
  }
}

async function addressAutomation(page: Page, postcode: string): Promise<BinAddress[]> {
  await page.setUserAgent(BROWSER_UA);
  await passCloudflare(page);
  if (!(await submitPostcode(page, postcode))) return [];

  return page.evaluate((sel: string, pc: string): BinAddress[] => {
    const el = document.querySelector(sel) as HTMLSelectElement | null;
    if (!el) return [];
    return Array.from(el.options)
      .filter(o => o.value && o.value !== '0' && !/please select|^select/i.test(o.text))
      .map(o => ({
        uprn: o.value.trim(),
        display: o.text.replace(/\s+/g, ' ').trim(),
        postcode: pc.trim().toUpperCase(),
      }));
  }, ADDRESS_SELECT, postcode);
}

async function collectionAutomation(page: Page, address: BinAddress): Promise<BinCollection[]> {
  await page.setUserAgent(BROWSER_UA);
  await passCloudflare(page);
  if (!(await submitPostcode(page, address.postcode))) return [];

  const selected = await page.evaluate(
    (sel: string, uprn: string): boolean => {
      const el = document.querySelector(sel) as HTMLSelectElement | null;
      if (!el) return false;
      const opt = Array.from(el.options).find(o => o.value.trim() === uprn);
      if (!opt) return false;
      el.value = opt.value;
      el.dispatchEvent(new Event('change', { bubbles: true }));
      return true;
    },
    ADDRESS_SELECT,
    address.uprn,
  );
  if (!selected) return [];

  await new Promise(r => setTimeout(r, 500));

  try {
    await page.waitForSelector(NEXT_BUTTON, { timeout: 10000 });
    await page.click(NEXT_BUTTON);
  } catch {
    return [];
  }

  // Wait for the BINCOLLECTIONCHECKERFormData script var to appear.
  try {
    await page.waitForFunction(
      () => {
        const scripts = Array.from(document.querySelectorAll('script'));
        return scripts.some(s => /BINCOLLECTIONCHECKERFormData\s*=/.test(s.textContent ?? ''));
      },
      { timeout: 20000 },
    );
  } catch {
    return [];
  }

  const rawHtml = await page.content();
  const b64Match = rawHtml.match(/var\s+BINCOLLECTIONCHECKERFormData\s*=\s*"([^"]+)"/);
  if (!b64Match) return [];

  let data: Record<string, unknown>;
  try {
    const decoded = Buffer.from(b64Match[1], 'base64').toString('utf-8');
    data = JSON.parse(decoded) as Record<string, unknown>;
  } catch {
    return [];
  }

  const household = data['HOUSEHOLDCOLLECTIONS_1'] as Record<string, unknown> | undefined;
  const displayHtml = household?.['DISPLAYHOUSEHOLD'];
  if (typeof displayHtml !== 'string' || !displayHtml) return [];

  return parseGatesheadHtml(displayHtml);
}

export const gatesheadAdapter = puppeteerAdapter({
  gss_code: GATESHEAD_GSS_CODE,
  addressAutomation,
  collectionAutomation,
});
