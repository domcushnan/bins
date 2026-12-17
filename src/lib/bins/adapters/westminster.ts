/**
 * Westminster City Council bin day adapter.
 * GSS: E09000033
 *
 * Street-level (not per-property) collection schedules on a classic
 * ASP.NET WebForms site:
 *   GET  /streetsearch.aspx → <select name="dlstreets"> of USRN options
 *                             + __VIEWSTATE / __EVENTVALIDATION + cookie.
 *   POST same URL with dlstreets={usrn} → 302 redirect to
 *        /streetreport.aspx?Street=…&USRN=… (collection schedule HTML).
 *
 * Hybrid: htmlScrapeAdapter for the street list lookup (single GET);
 * sessionFlowAdapter for the collection (acquireSession captures the
 * VIEWSTATE+cookies, collectionRequestInit POSTs the USRN with
 * redirect:'follow' so the schedule HTML lands in parseCollections).
 */

import type { BinAdapter } from './base';
import type { BinAddress, BinCollection } from '../types';
import { htmlScrapeAdapter } from '../factories/html-scrape';
import { sessionFlowAdapter } from '../factories/session-flow';

const GSS_CODE = 'E09000033';

const BASE_URL = 'https://transact.westminster.gov.uk/env';
const STREETSEARCH = `${BASE_URL}/streetsearch.aspx`;

const BROWSER_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 ' +
  '(KHTML, like Gecko) Chrome/134.0.0.0 Safari/537.36';

interface WestSession {
  viewstate: string;
  eventval: string;
  cookies: string;
}

function normalisePostcode(pc: string): string {
  return pc.trim().toUpperCase().replace(/\s+/, ' ');
}
function outwardCode(pc: string): string {
  return normalisePostcode(pc).split(' ')[0];
}
function extractHiddenField(html: string, name: string): string {
  return html.match(new RegExp(`name="${name}"[^>]*value="([^"]*)"`, 'i'))?.[1] ?? '';
}
function stripTags(html: string): string {
  return html
    .replace(/<script[^>]*>[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[^>]*>[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&nbsp;/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

const BIN_TYPE_MAP: Array<[RegExp, BinCollection['bin_type']]> = [
  [/food/i, 'food'],
  [/recycl/i, 'recycling'],
  [/garden|green\s+waste/i, 'garden'],
  [/glass/i, 'glass'],
  [/clinical|medical/i, 'clinical'],
  [/rubbish|domestic|general|residual|refuse|waste/i, 'general'],
];

const COLOUR_MAP: Array<[RegExp, string]> = [
  [/black|rubbish|refuse|domestic/i, 'black'],
  [/blue|recycl/i, 'blue'],
  [/green|garden/i, 'green'],
  [/brown|food/i, 'brown'],
  [/glass/i, 'clear'],
];

function inferBinType(t: string): BinCollection['bin_type'] {
  for (const [re, type] of BIN_TYPE_MAP) if (re.test(t)) return type;
  return 'other';
}
function inferColour(t: string): string {
  for (const [re, c] of COLOUR_MAP) if (re.test(t)) return c;
  return 'unknown';
}

function nextWeekday(): string {
  const d = new Date();
  const day = d.getDay();
  const daysUntilMonday = day === 0 ? 1 : day === 6 ? 2 : 0;
  d.setDate(d.getDate() + daysUntilMonday);
  return d.toISOString().slice(0, 10);
}

function parseStreetReport(html: string): BinCollection[] {
  const collections: BinCollection[] = [];

  const rubbishStart = html.indexOf('pnlrubbishcollection');
  const recyclingStart = html.indexOf('lblrecyclingcollections');
  const streetCleanStart = html.indexOf('pnlstreetcleaning');

  const sections: Array<{ html: string; label: string }> = [];
  if (rubbishStart > 0) {
    const end = recyclingStart > rubbishStart ? recyclingStart : streetCleanStart;
    sections.push({
      html: html.slice(rubbishStart, end > 0 ? end : rubbishStart + 3000),
      label: 'Residential rubbish and commercial waste',
    });
  }
  if (recyclingStart > 0) {
    const end = streetCleanStart > recyclingStart ? streetCleanStart : recyclingStart + 3000;
    sections.push({ html: html.slice(recyclingStart, end), label: 'Recycling' });
  }

  const weekday = nextWeekday();

  for (const section of sections) {
    const bin_type = inferBinType(section.label);
    const colour = inferColour(section.label);

    const rowRe = /<tr[^>]*>([\s\S]*?)<\/tr>/gi;
    let rowMatch: RegExpExecArray | null;
    while ((rowMatch = rowRe.exec(section.html)) !== null) {
      const cells = rowMatch[1].match(/<td[^>]*>([\s\S]*?)<\/td>/gi);
      if (!cells || cells.length < 4) continue;

      const cleanCell = (c: string) =>
        c.replace(/<[^>]+>/g, '').replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ').trim();

      const location = cleanCell(cells[0] ?? '');
      const serviceDesc = cleanCell(cells[1] ?? '');
      if (/location|service\s+desc/i.test(location)) continue;
      if (!location && !serviceDesc) continue;

      collections.push({
        bin_type: inferBinType(serviceDesc || section.label),
        date: weekday,
        colour: inferColour(serviceDesc || section.label),
        frequency: 'weekly',
        notes: [location, serviceDesc].filter(Boolean).join(' – ') || undefined,
      });
    }

    if (collections.filter(c => c.bin_type === bin_type).length === 0) {
      const text = stripTags(section.html);
      if (/collection/i.test(text)) {
        collections.push({ bin_type, date: weekday, colour, frequency: 'weekly' });
      }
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

const addressImpl = htmlScrapeAdapter({
  gss_code: GSS_CODE,

  addressUrl: () => STREETSEARCH,
  addressRequestInit: () => ({ headers: { 'User-Agent': BROWSER_UA } }),
  parseAddresses: (html, postcode): BinAddress[] => {
    const selectMatch = html.match(
      /<select[^>]*name="dlstreets"[^>]*>([\s\S]*?)<\/select>/i,
    );
    if (!selectMatch) return [];

    const norm = normalisePostcode(postcode);
    const outward = outwardCode(norm);

    const streets: { id: string; name: string }[] = [];
    const optRe = /<option\s+value="(\d+)">([^<]+)<\/option>/gi;
    let m: RegExpExecArray | null;
    while ((m = optRe.exec(selectMatch[1])) !== null) {
      streets.push({ id: m[1], name: m[2].trim() });
    }

    return streets
      .filter(s => s.name.match(/^[A-Z]/i))
      .slice(0, 20)
      .map(s => ({
        uprn: s.id,
        display: `${s.name} (${outward})`,
        postcode: norm,
      }));
  },

  collectionUrl: () => STREETSEARCH,
  parseCollections: () => [],

  dedupe: false,
});

const sessionImpl = sessionFlowAdapter<WestSession>({
  gss_code: GSS_CODE,
  acquireSession: async (): Promise<WestSession | null> => {
    const res = await fetch(STREETSEARCH, {
      headers: { 'User-Agent': BROWSER_UA },
    }).catch(() => null);
    if (!res || !res.ok) return null;

    const html = await res.text().catch(() => '');
    const viewstate = extractHiddenField(html, '__VIEWSTATE');
    const eventval = extractHiddenField(html, '__EVENTVALIDATION');
    if (!viewstate) return null;

    const cookies = (res.headers.get('set-cookie') ?? '')
      .split(',')
      .map(c => c.trim().split(';')[0])
      .join('; ');

    return { viewstate, eventval, cookies };
  },

  addressUrl: () => STREETSEARCH,
  parseAddresses: () => [],

  collectionUrl: () => STREETSEARCH,
  collectionRequestInit: (address, session) => ({
    method: 'POST',
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded',
      'User-Agent': BROWSER_UA,
      'Referer': STREETSEARCH,
      'Origin': 'https://transact.westminster.gov.uk',
      ...(session.cookies ? { 'Cookie': session.cookies } : {}),
    },
    body: new URLSearchParams({
      '__VIEWSTATE': session.viewstate,
      '__EVENTVALIDATION': session.eventval,
      'dlstreets': address.uprn,
      'btnsearch': '    Search > >    ',
    }).toString(),
    redirect: 'follow',
  }),
  parseCollections: (html): BinCollection[] => {
    if (!html.includes('pnlrubbishcollection') && !html.includes('lblrecyclingcollections')) {
      return [];
    }
    return parseStreetReport(html);
  },

  dedupe: false,
});

export const westminsterAdapter: BinAdapter = {
  lookupAddresses: addressImpl.lookupAddresses,
  getCollections: sessionImpl.getCollections,
};

export { GSS_CODE as WESTMINSTER_GSS_CODE };
