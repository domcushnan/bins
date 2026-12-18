/**
 * Renfrewshire Council bin day adapter.
 * GSS: S12000038
 *
 *   Address: Drupal antibot form. GET form for form_build_id + form_id,
 *            POST postcode (+ empty `url` honeypot) → <select name="uprn">.
 *   Collection: GET /…/view/{uprn} → HTML with an embedded
 *               <script id="collections-data" type="application/json">
 *               { "YYYY-MM-DD": { "Service Name": {Name, ShortName, Colour,
 *                 ScheduledStart} | null, ... }, ... }.
 *
 * Hybrid: sessionFlowAdapter for the address lookup (needs form tokens);
 * htmlScrapeAdapter for the collection lookup (no session needed).
 */

import type { BinAdapter } from './base';
import type { BinAddress, BinCollection } from '../types';
import { htmlScrapeAdapter } from '../factories/html-scrape';
import { sessionFlowAdapter } from '../factories/session-flow';

export const GSS_CODE = 'S12000038';

const BASE_URL = 'https://www.renfrewshire.gov.uk';
const FORM_PATH =
  '/bins-and-recycling/bin-collection/bin-collection-calendar/check-your-bin-collection-day';
const VIEW_PATH = `${FORM_PATH}/view`;
const FORM_URL = `${BASE_URL}${FORM_PATH}`;

const BROWSER_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 ' +
  '(KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36';

interface RenfrewSession { formBuildId: string; formId: string }

const BIN_TYPE_MAP: Array<[RegExp, BinCollection['bin_type']]> = [
  // https://www.renfrewshire.gov.uk/bins-and-recycling/bin-collection/what-goes-your-bins-and-rubbish-sacks
  [/brown\s+bin/i, 'food'],
  [/(blue|green)\s+bin/i, 'recycling'],
  [/food/i,               'food'],
  [/green\s*sack/i,       'garden'],
  [/garden/i,             'garden'],
  [/glass/i,              'glass'],
  [/blue\s*sack|recycl/i, 'recycling'],
  [/grey|gray|general|refuse|residual|rubbish/i, 'general'],
];

function inferBinType(name: string): BinCollection['bin_type'] {
  for (const [re, t] of BIN_TYPE_MAP) if (re.test(name)) return t;
  return 'other';
}

function namedColour(
  binType: BinCollection['bin_type'],
  hexColour?: string,
  shortName?: string,
): string {
  if (shortName) {
    const s = shortName.toLowerCase();
    if (s === 'blue')  return 'blue';
    if (s === 'green') return 'green';
    if (s === 'grey')  return 'grey';
    if (s === 'food' || s === 'brown')  return 'brown';
  }
  if (hexColour) {
    const h = hexColour.toLowerCase();
    if (h === '#0871d2') return 'blue';
    if (h === '#098046') return 'green';
    if (h === '#4b6575') return 'grey';
    if (h === '#935733') return 'brown';
  }
  switch (binType) {
    case 'general':   return 'grey';
    case 'recycling': return 'blue';
    case 'garden':    return 'green';
    case 'food':      return 'brown';
    default:          return 'unknown';
  }
}

function extractHiddenInput(html: string, name: string): string {
  return html.match(new RegExp(`name="${name}"[^>]*value="([^"]*)"`, 'i'))?.[1] ?? '';
}

const addressImpl = sessionFlowAdapter<RenfrewSession>({
  gss_code: GSS_CODE,
  acquireSession: async (): Promise<RenfrewSession | null> => {
    const res = await fetch(FORM_URL, {
      headers: { 'User-Agent': BROWSER_UA, 'Accept': 'text/html' },
    }).catch(() => null);
    if (!res || !res.ok) return null;
    const html = await res.text().catch(() => '');
    const formBuildId = extractHiddenInput(html, 'form_build_id');
    if (!formBuildId) return null;
    return {
      formBuildId,
      formId: extractHiddenInput(html, 'form_id') || 'ren_waste_collection_postcode_form',
    };
  },

  addressUrl: () => FORM_URL,
  addressRequestInit: (postcode, session) => ({
    method: 'POST',
    headers: {
      'User-Agent': BROWSER_UA,
      'Content-Type': 'application/x-www-form-urlencoded',
      'Accept': 'text/html',
      'Origin': BASE_URL,
      'Referer': FORM_URL,
    },
    body: new URLSearchParams({
      'postcode_container[postcode]': postcode,
      'form_build_id': session.formBuildId,
      'form_id': session.formId,
      'url': '',
    }).toString(),
  }),
  parseAddresses: (html, postcode): BinAddress[] => {
    const selectMatch = html.match(/<select[^>]+name="uprn"[^>]*>([\s\S]*?)<\/select>/i);
    const inner = selectMatch ? selectMatch[1] : html;

    if (!selectMatch && /No address found|0 results/i.test(html)) return [];

    const out: BinAddress[] = [];
    const optRe = /<option[^>]+value="(\d{6,})"[^>]*>([\s\S]*?)<\/option>/gi;
    let m: RegExpExecArray | null;
    while ((m = optRe.exec(inner)) !== null) {
      const uprn = m[1].trim();
      const display = m[2].replace(/<[^>]+>/g, '').trim();
      if (uprn && display && !/please select|select address/i.test(display)) {
        out.push({ uprn, display, postcode });
      }
    }
    return out;
  },

  collectionUrl: () => BASE_URL,
  parseCollections: () => [],

  dedupe: false,
});

const collectionImpl = htmlScrapeAdapter({
  gss_code: GSS_CODE,

  addressUrl: () => BASE_URL,
  parseAddresses: () => [],

  collectionUrl: (address) =>
    `${BASE_URL}${VIEW_PATH}/${encodeURIComponent(address.uprn)}`,
  collectionRequestInit: () => ({
    headers: { 'User-Agent': BROWSER_UA, 'Accept': 'text/html' },
  }),
  parseCollections: (html): BinCollection[] => {
    if (/does not get bin collections/i.test(html) || /No address found/i.test(html)) {
      return [];
    }

    const jsonMatch = html.match(
      /<script[^>]+id="collections-data"[^>]*>([\s\S]*?)<\/script>/i,
    );
    if (!jsonMatch) return [];

    let rawData: Record<string, Record<string, { Name?: string; ShortName?: string; Colour?: string; ScheduledStart?: string } | null>>;
    try { rawData = JSON.parse(jsonMatch[1]); } catch { return []; }

    const out: BinCollection[] = [];
    const seen = new Set<string>();
    for (const [dateStr, services] of Object.entries(rawData)) {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) continue;
      for (const [serviceName, entry] of Object.entries(services)) {
        if (!entry) continue;
        const name = entry.Name ?? serviceName;
        const bin_type = inferBinType(name);
        const colour = namedColour(bin_type, entry.Colour, entry.ShortName);
        const key = `${dateStr}:${bin_type}:${colour}`;
        if (seen.has(key)) continue;
        seen.add(key);

        out.push({
          bin_type,
          date: dateStr,
          colour,
          frequency: 'unknown',
          notes: entry.ShortName ?? entry.Name,
        });
      }
    }
    out.sort((a, b) => a.date.localeCompare(b.date));
    return out;
  },

  dedupe: false,
});

export const renfrewshireAdapter: BinAdapter = {
  lookupAddresses: addressImpl.lookupAddresses,
  getCollections: collectionImpl.getCollections,
};

export { GSS_CODE as RENFREWSHIRE_GSS_CODE };
