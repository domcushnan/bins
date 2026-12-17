/**
 * Ceredigion County Council bin day adapter.
 * GSS: W06000008
 *
 * Ebase Xi session-based multi-step web form
 * (forms.ceredigion.gov.uk/ebase/ufsmain?formid=REFUSE_ROUTES).
 * No public REST/JSON API; every step lives behind the interactive form.
 * Wired via puppeteerAdapter — the factory handles browser lifecycle.
 */

import type { Page } from 'puppeteer-core';
import type { BinAddress, BinCollection } from '../types';
import { puppeteerAdapter } from '../factories/puppeteer';

const GSS_CODE = 'W06000008';
const FORM_URL = 'https://forms.ceredigion.gov.uk/ebase/ufsmain?formid=REFUSE_ROUTES';

async function openForm(page: Page): Promise<void> {
  await page.setUserAgent('Mozilla/5.0 (compatible; BinDayBot/1.0)');
  await page.goto(FORM_URL, { waitUntil: 'networkidle2', timeout: 30000 });
  try {
    await page.waitForSelector('#ccc-reject-settings', { timeout: 5000 });
    await page.click('#ccc-reject-settings');
  } catch { /* cookie banner absent */ }
}

async function submitPostcode(page: Page, postcode: string): Promise<boolean> {
  const postcodeInput = "input[data-ebv-desc='Postcode']";
  const findButton = "input[value='Find Address']";
  const addressDropdown = "select[data-ebv-desc='Select Address']";

  try {
    await page.waitForSelector(postcodeInput, { timeout: 15000 });
    await page.click(postcodeInput, { count: 3 });
    await page.type(postcodeInput, postcode.trim().toUpperCase());

    await page.waitForSelector(findButton, { timeout: 10000 });
    await page.click(findButton);

    await page.waitForFunction(
      (sel: string) => {
        const el = document.querySelector(sel) as HTMLSelectElement | null;
        return el !== null && el.options.length > 1;
      },
      { timeout: 20000 },
      addressDropdown,
    );
    return true;
  } catch {
    return false;
  }
}

const TYPE_MAP: Array<[RegExp, BinCollection['bin_type']]> = [
  [/clear\s*recycl|recycl.*bag|bag.*recycl/i, 'recycling'],
  [/recycl/i, 'recycling'],
  [/food\s*waste|food/i, 'food'],
  [/garden|green\s*waste/i, 'garden'],
  [/glass/i, 'glass'],
  [/clinical|medical|hygiene|ahp|absorbent/i, 'clinical'],
  [/residual|general|non.recycl|black\s*bag|refuse|rubbish/i, 'general'],
];

function inferBinType(text: string): BinCollection['bin_type'] {
  for (const [re, type] of TYPE_MAP) if (re.test(text)) return type;
  return 'other';
}

const COLOUR_MAP: Array<[RegExp, string]> = [
  [/clear/i, 'clear'],
  [/black/i, 'black'],
  [/blue/i, 'blue'],
  [/green/i, 'green'],
  [/brown/i, 'brown'],
  [/purple/i, 'purple'],
  [/red/i, 'red'],
  [/yellow/i, 'yellow'],
  [/silver|grey|gray/i, 'grey'],
  [/orange/i, 'orange'],
];

function inferColour(text: string): string {
  for (const [re, c] of COLOUR_MAP) if (re.test(text)) return c;
  if (/recycl.*bag|clear/i.test(text)) return 'clear';
  if (/food/i.test(text)) return 'black';
  if (/glass/i.test(text)) return 'green';
  if (/garden/i.test(text)) return 'green';
  if (/residual|refuse|general|black.bag/i.test(text)) return 'black';
  return 'unknown';
}

function inferFrequency(binType: BinCollection['bin_type']): BinCollection['frequency'] {
  if (binType === 'general') return 'weekly';
  if (binType === 'recycling' || binType === 'food' || binType === 'garden') return 'fortnightly';
  return 'unknown';
}

const MONTHS: Record<string, number> = {
  january: 1, february: 2, march: 3, april: 4,
  may: 5, june: 6, july: 7, august: 8,
  september: 9, october: 10, november: 11, december: 12,
};

function parseCollectionDate(raw: string): string | null {
  const m = raw.match(/(\d{1,2})(?:st|nd|rd|th)?\s+([A-Za-z]+)/);
  if (!m) return null;

  const day = parseInt(m[1], 10);
  const month = MONTHS[m[2].toLowerCase()];
  if (!month) return null;

  const now = new Date();
  let year = now.getFullYear();
  const candidate = new Date(year, month - 1, day);
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  if (candidate < today) year += 1;

  return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

function parseResultsHtml(html: string): BinCollection[] {
  const collections: BinCollection[] = [];

  const PANEL_RE = /<div[^>]+class="[^"]*eb-OL2RoeVH-panel[^"]*"[^>]*>([\s\S]*?)<\/div>/gi;
  let panelMatch: RegExpExecArray | null;

  while ((panelMatch = PANEL_RE.exec(html)) !== null) {
    const panelContent = panelMatch[1];
    const spans = [...panelContent.matchAll(/<span[^>]*>([\s\S]*?)<\/span>/gi)];
    if (spans.length === 0) continue;

    let dateStr: string | null = null;
    for (let i = spans.length - 1; i >= 0; i--) {
      const text = spans[i][1].replace(/<[^>]+>/g, '').trim();
      if (/next\s+collection:/i.test(text)) {
        dateStr = parseCollectionDate(text);
        break;
      }
    }
    if (!dateStr) continue;

    const panelEnd = panelMatch.index + panelMatch[0].length;
    const afterPanel = html.slice(panelEnd, panelEnd + 2000);

    const binTypes: string[] = [];
    const WASTE_RE = /<div[^>]+class="[^"]*waste_image[^"]*"[^>]*>([\s\S]*?)<\/div>/gi;
    let wasteMatch: RegExpExecArray | null;
    while ((wasteMatch = WASTE_RE.exec(afterPanel)) !== null) {
      if (wasteMatch.index > 500) break;
      const labelSpan = wasteMatch[1].match(/<span[^>]*>([\s\S]*?)<\/span>/i);
      if (labelSpan) {
        const label = labelSpan[1].replace(/<[^>]+>/g, '').trim();
        if (label) binTypes.push(label);
      }
    }

    if (binTypes.length === 0) {
      for (const span of spans) {
        const t = span[1].replace(/<[^>]+>/g, '').trim();
        if (t && !/next\s+collection:|^\d+$/.test(t) && t.length > 2) {
          binTypes.push(t);
        }
      }
    }

    for (const label of binTypes) {
      const bin_type = inferBinType(label);
      collections.push({
        bin_type,
        date: dateStr,
        colour: inferColour(label),
        frequency: inferFrequency(bin_type),
        notes: label.slice(0, 200) || undefined,
      });
    }

    if (binTypes.length === 0) {
      collections.push({
        bin_type: 'other',
        date: dateStr,
        colour: 'unknown',
        frequency: 'unknown',
      });
    }
  }

  const seen = new Set<string>();
  return collections.filter(c => {
    const key = `${c.date}:${c.bin_type}:${c.notes ?? ''}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

/**
 * Turn the Ebase "Select Address" options into addresses. Option values are
 * 0-based row indices, so "0" is the first real address (often the only one);
 * only the placeholder option has an empty value.
 */
export function addressesFromOptions(
  options: ReadonlyArray<{ value: string; text: string }>,
  postcode: string,
): BinAddress[] {
  const pc = postcode.trim().toUpperCase();
  return options
    .filter(o => o.value !== '' && o.text.trim() && !/^\s*(please\s+)?select\b/i.test(o.text))
    .map(o => ({ uprn: o.text.trim(), display: o.text.trim(), postcode: pc }));
}

async function addressAutomation(page: Page, postcode: string): Promise<BinAddress[]> {
  await openForm(page);
  if (!await submitPostcode(page, postcode)) return [];

  const options = await page.evaluate((sel: string) => {
    const el = document.querySelector(sel) as HTMLSelectElement | null;
    return el ? Array.from(el.options).map(o => ({ value: o.value, text: o.text })) : [];
  }, "select[data-ebv-desc='Select Address']");
  return addressesFromOptions(options, postcode);
}

async function collectionAutomation(page: Page, address: BinAddress): Promise<BinCollection[]> {
  await openForm(page);
  if (!await submitPostcode(page, address.postcode)) return [];

  const addressDropdown = "select[data-ebv-desc='Select Address']";
  const selected = await page.evaluate(
    (sel: string, displayText: string): boolean => {
      const el = document.querySelector(sel) as HTMLSelectElement | null;
      if (!el) return false;
      // No named helper functions in here: bundlers that keep names wrap them
      // in __name(), which doesn't exist inside the page.
      const target = displayText.toUpperCase().replace(/\s+/g, ' ').trim();
      const opt = Array.from(el.options).find(o => {
        const text = o.text.toUpperCase().replace(/\s+/g, ' ').trim();
        return text === target || text.startsWith(target.slice(0, 15));
      });
      if (opt) {
        el.value = opt.value;
        el.dispatchEvent(new Event('change', { bubbles: true }));
        return true;
      }
      if (el.options.length > 1) {
        el.selectedIndex = 1;
        el.dispatchEvent(new Event('change', { bubbles: true }));
        return true;
      }
      return false;
    },
    addressDropdown,
    address.display,
  );
  if (!selected) return [];

  await new Promise(r => setTimeout(r, 500));

  const nextBtn = "input[value='Next']";
  await page.waitForSelector(nextBtn, { timeout: 10000 });
  await page.click(nextBtn);

  try {
    await page.waitForSelector('.eb-OL2RoeVH-panel', { timeout: 20000 });
  } catch {
    try {
      await page.waitForFunction(
        () => document.body.innerText.includes('Next collection:'),
        { timeout: 10000 },
      );
    } catch { /* no collection data */ }
  }

  await new Promise(r => setTimeout(r, 1500));

  const html = await page.evaluate(() => {
    const form = document.querySelector('form');
    return form ? form.innerHTML : document.body.innerHTML;
  });
  return parseResultsHtml(html);
}

export const ceredigionAdapter = puppeteerAdapter({
  gss_code: GSS_CODE,
  addressAutomation,
  collectionAutomation,
});

export { GSS_CODE as CEREDIGION_GSS_CODE };
