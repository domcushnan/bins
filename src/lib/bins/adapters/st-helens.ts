/**
 * St Helens Borough Council bin day adapter.
 * GSS: E08000013
 *
 * Street-based servlet at secure.sthelens.net with three per-type
 * endpoints (BlackBlueCollection, GreenCollection, PinkCollection).
 *
 *   Address: postcodes.io thoroughfare → GET BlackBlueCollection
 *            ?streetName={street} → <option> list of full street names.
 *            Hand-rolled (external geocoder + servlet-specific shape).
 *   Collection: htmlScrapeAdapter wraps the first endpoint
 *               (BlackBlueCollection); async parseCollections also fetches
 *               the Green and Pink endpoints and combines all three.
 *               Each endpoint may need a follow-up POST when multiple
 *               streets match.
 */

import type { BinAdapter } from './base';
import type { BinAddress, BinCollection } from '../types';
import { htmlScrapeAdapter } from '../factories/html-scrape';
import { dedupeCollections } from '../parsing';

export const ST_HELENS_GSS_CODE = 'E08000013';

const BASE_URL = 'https://secure.sthelens.net/servlet/collectiondates';
const BROWSER_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 ' +
  '(KHTML, like Gecko) Chrome/134.0.0.0 Safari/537.36';

const HEADERS = {
  'User-Agent': BROWSER_UA,
  'Accept': 'text/html',
  'Referer': `${BASE_URL}/CollectionDatesMenu`,
};

const ENDPOINTS = [
  { path: 'BlackBlueCollection', label: 'Black box / Blue bags' },
  { path: 'GreenCollection', label: 'Green bin' },
  { path: 'PinkCollection', label: 'Pink bags (food)' },
] as const;

const BIN_TYPE_MAP: Array<[RegExp, BinCollection['bin_type']]> = [
  [/recycl|blue\s*bag|black\s*box/i, 'recycling'],
  [/garden|green\s*bin/i, 'garden'],
  [/food|pink\s*bag/i, 'food'],
  [/glass/i, 'glass'],
  [/clinical|medical/i, 'clinical'],
  [/general|refuse|rubbish|residual|black\s*bin|grey/i, 'general'],
];

function inferBinType(t: string): BinCollection['bin_type'] {
  for (const [re, type] of BIN_TYPE_MAP) if (re.test(t)) return type;
  return 'other';
}

const COLOUR_MAP: Array<[RegExp, string]> = [
  [/black\s*box/i, 'black'],
  [/blue\s*bag|recycl/i, 'blue'],
  [/green\s*bin|garden/i, 'green'],
  [/brown/i, 'brown'],
  [/grey/i, 'grey'],
  [/pink\s*bag/i, 'pink'],
];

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

function parseDate(raw: string): string | null {
  const m = raw.match(/(\d{1,2})(?:st|nd|rd|th)?\s+([A-Za-z]+)\s+(\d{4})/i);
  if (m) {
    const moNum = MONTHS[m[2].toLowerCase()];
    if (moNum) return `${m[3]}-${moNum}-${m[1].padStart(2, '0')}`;
  }
  const slash = raw.match(/(\d{1,2})\/(\d{1,2})\/(\d{4})/);
  return slash
    ? `${slash[3]}-${slash[2].padStart(2, '0')}-${slash[1].padStart(2, '0')}`
    : null;
}

async function fetchScheduleHtml(
  path: string,
  streetName: string,
  pickHint: string,
): Promise<string> {
  // First the simple GET — for a single-street match, this returns the
  // schedule directly; for multi-street it returns a <select> + form.
  const res = await fetch(
    `${BASE_URL}/${path}?streetName=${encodeURIComponent(streetName)}`,
    { headers: HEADERS },
  ).catch(() => null);
  if (!res || !res.ok) return '';
  const html = await res.text().catch(() => '');

  const selectMatch = html.match(/<select[^>]*>([\s\S]*?)<\/select>/i);
  if (!selectMatch) return html;

  // Multiple streets — POST the first one (or the one matching the pickHint).
  const optRe = /<option[^>]*>([\s\S]*?)<\/option>/gi;
  let firstValue = '';
  let m: RegExpExecArray | null;
  const hint = pickHint.toUpperCase().split(' ')[0];
  while ((m = optRe.exec(selectMatch[1])) !== null) {
    const display = m[1].replace(/<[^>]+>/g, '').trim();
    if (!display) continue;
    if (!firstValue) firstValue = display;
    if (hint && display.toUpperCase().includes(hint)) {
      firstValue = display;
      break;
    }
  }
  if (!firstValue) return html;

  const postRes = await fetch(`${BASE_URL}/${path}`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded',
      'User-Agent': BROWSER_UA,
      'Accept': 'text/html',
      'Referer': `${BASE_URL}/${path}?streetName=${encodeURIComponent(streetName)}`,
    },
    body: new URLSearchParams({
      FullStreetName: firstValue,
      submit: 'Confirm',
    }).toString(),
    redirect: 'follow',
  }).catch(() => null);
  return postRes?.ok ? await postRes.text().catch(() => '') : html;
}

function parseScheduleHtml(html: string, label: string): BinCollection[] {
  const out: BinCollection[] = [];
  const text = html
    .replace(/<script[^>]*>[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[^>]*>[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/\s+/g, ' ');

  const currentYear = new Date().getFullYear();
  const today = new Date().toISOString().slice(0, 10);

  const monthBlockRe =
    /((?:\d{1,2}(?:st|nd|rd|th)?\/)*\d{1,2}(?:st|nd|rd|th)?)\s+([A-Za-z]+)/g;
  let mb: RegExpExecArray | null;
  while ((mb = monthBlockRe.exec(text)) !== null) {
    const moNum = MONTHS[mb[2].toLowerCase()];
    if (!moNum) continue;

    for (const dp of mb[1].split('/')) {
      const day = dp.replace(/\D/g, '');
      if (!day) continue;

      for (const yr of [currentYear, currentYear + 1]) {
        const iso = `${yr}-${moNum}-${day.padStart(2, '0')}`;
        if (iso >= today) {
          out.push({
            bin_type: inferBinType(label),
            date: iso,
            colour: inferColour(label),
            frequency: 'fortnightly',
            notes: label,
          });
          break;
        }
      }
    }
  }

  // Also try "DD Month YYYY" / "DD/MM/YYYY".
  const looseDateRe = /(\d{1,2}(?:st|nd|rd|th)?\s+[A-Za-z]+\s+\d{4})|(\d{1,2}\/\d{1,2}\/\d{4})/g;
  let lm: RegExpExecArray | null;
  while ((lm = looseDateRe.exec(text)) !== null) {
    const iso = parseDate(lm[0]);
    if (iso && iso >= today) {
      out.push({
        bin_type: inferBinType(label),
        date: iso,
        colour: inferColour(label),
        frequency: 'fortnightly',
        notes: label,
      });
    }
  }
  return out;
}

const collectionImpl = htmlScrapeAdapter({
  gss_code: ST_HELENS_GSS_CODE,

  addressUrl: () => BASE_URL,
  parseAddresses: () => [],

  // collectionUrl/Init return a dummy GET — the real fetching happens
  // inside parseCollections, which calls all three endpoints in turn.
  collectionUrl: () => BASE_URL,
  collectionRequestInit: () => ({ method: 'GET', headers: HEADERS }),
  parseCollections: async (_body, address): Promise<BinCollection[]> => {
    const streetName = address.uprn || address.display;
    const collections: BinCollection[] = [];
    for (const { path, label } of ENDPOINTS) {
      const html = await fetchScheduleHtml(path, streetName, address.display);
      if (!html) continue;
      collections.push(...parseScheduleHtml(html, label));
    }
    return dedupeCollections(collections);
  },

  dedupe: false,
});

async function resolveStreetName(postcode: string): Promise<string | null> {
  const res = await fetch(
    `https://api.postcodes.io/postcodes/${encodeURIComponent(postcode)}`,
    { headers: { 'User-Agent': BROWSER_UA } },
  ).catch(() => null);
  if (!res || !res.ok) return null;
  const data = (await res.json().catch(() => null)) as
    { result?: { thoroughfare?: string | null } } | null;
  return data?.result?.thoroughfare ?? null;
}

export const stHelensAdapter: BinAdapter = {
  async lookupAddresses(postcode: string): Promise<BinAddress[]> {
    const pc = postcode.trim().toUpperCase().replace(/\s+/, ' ');
    const street = await resolveStreetName(pc);
    if (!street) {
      return [{ uprn: '', display: `Enter street name for ${pc}`, postcode: pc }];
    }

    const res = await fetch(
      `${BASE_URL}/BlackBlueCollection?streetName=${encodeURIComponent(street)}`,
      { headers: HEADERS },
    ).catch(() => null);
    if (!res || !res.ok) return [];

    const html = await res.text().catch(() => '');
    const out: BinAddress[] = [];

    const selectMatch = html.match(/<select[^>]*>([\s\S]*?)<\/select>/i);
    if (selectMatch) {
      const optRe = /<option[^>]*>([\s\S]*?)<\/option>/gi;
      let m: RegExpExecArray | null;
      while ((m = optRe.exec(selectMatch[1])) !== null) {
        const display = m[1].replace(/<[^>]+>/g, '').trim();
        if (!display || /please select|select/i.test(display)) continue;
        out.push({ uprn: display, display, postcode: pc });
      }
    }

    if (out.length === 0 && street) {
      out.push({ uprn: street, display: street, postcode: pc });
    }
    return out;
  },
  getCollections: collectionImpl.getCollections,
};
