/**
 * Dumfries and Galloway Council bin day adapter.
 * GSS: S12000006
 *
 * LocalGov Drupal waste-collection schedule page.
 *
 *   Address: GET /bins-recycling/waste-collection-schedule/find?postcode={pc}
 *            → HTML with <select name="uprn">.
 *   Collection: same URL needs to be GET'd again for form_build_id + cookies,
 *               then POSTed with uprn + form_build_id + form_id to render the
 *               schedule. Wired through sessionFlowAdapter where the GET is
 *               the acquireSession step.
 */

import type { BinAdapter } from './base';
import type { BinAddress, BinCollection } from '../types';
import { htmlScrapeAdapter } from '../factories/html-scrape';
import { sessionFlowAdapter } from '../factories/session-flow';

const GSS_CODE = 'S12000006';
const BASE_URL = 'https://www.dumfriesandgalloway.gov.uk';
const SCHEDULE_PATH = '/bins-recycling/waste-collection-schedule/find';

const HEADERS = {
  'User-Agent':
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 ' +
    '(KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
  'Accept': 'text/html,application/xhtml+xml',
  'Accept-Language': 'en-GB,en;q=0.9',
  'Referer': `${BASE_URL}${SCHEDULE_PATH}`,
};

interface DGSession { cookies: string; formBuildId: string }

const TYPE_MAP: Array<[RegExp, BinCollection['bin_type']]> = [
  [/food/i, 'food'],
  [/garden|green\s*waste/i, 'garden'],
  [/glass/i, 'glass'],
  [/clinical|medical|nappy/i, 'clinical'],
  [/recycl|blue\s*bin|commingl/i, 'recycling'],
  [/general|residual|grey|black/i, 'general'],
];

const COLOUR_MAP: Array<[RegExp, string]> = [
  [/food/i, 'green'],
  [/garden/i, 'green'],
  [/glass/i, 'green'],
  [/blue\s*bin|recycl/i, 'blue'],
  [/grey|general|residual/i, 'grey'],
  [/black/i, 'black'],
  [/clinical/i, 'purple'],
];

const MONTHS: Record<string, string> = {
  january: '01', february: '02', march: '03', april: '04',
  may: '05', june: '06', july: '07', august: '08',
  september: '09', october: '10', november: '11', december: '12',
};

function parseDate(raw: string): string | null {
  const m = raw.match(/(\d{1,2})(?:st|nd|rd|th)?\s+([A-Za-z]+)\s+(\d{4})/);
  if (!m) return null;
  const mo = MONTHS[m[2].toLowerCase()];
  return mo ? `${m[3]}-${mo}-${m[1].padStart(2, '0')}` : null;
}

function inferType(t: string): BinCollection['bin_type'] {
  for (const [re, type] of TYPE_MAP) if (re.test(t)) return type;
  return 'other';
}
function inferColour(t: string): string {
  for (const [re, c] of COLOUR_MAP) if (re.test(t)) return c;
  return 'unknown';
}

function scheduleUrl(postcode: string): string {
  return `${BASE_URL}${SCHEDULE_PATH}?postcode=${encodeURIComponent(postcode)}`;
}

const addressImpl = htmlScrapeAdapter({
  gss_code: GSS_CODE,

  addressUrl: (postcode) => scheduleUrl(postcode),
  addressRequestInit: () => ({ headers: HEADERS }),
  parseAddresses: (html, postcode): BinAddress[] => {
    const selectMatch = html.match(/<select[^>]+name="uprn"[^>]*>([\s\S]*?)<\/select>/i);
    if (!selectMatch) return [];

    const out: BinAddress[] = [];
    const optRe = /<option[^>]+value="(\d+)"[^>]*>([^<]+)<\/option>/gi;
    let m: RegExpExecArray | null;
    while ((m = optRe.exec(selectMatch[1])) !== null) {
      const uprn = m[1].trim();
      const display = m[2].trim().replace(/\s+/g, ' ');
      if (uprn === '0' || !display || display.toLowerCase().includes('select')) continue;
      out.push({ uprn, display, postcode });
    }
    return out;
  },

  collectionUrl: () => BASE_URL,
  parseCollections: () => [],
  dedupe: false,
});

const sessionImpl = sessionFlowAdapter<DGSession>({
  gss_code: GSS_CODE,
  acquireSession: async (): Promise<DGSession | null> => {
    // acquireSession runs with no postcode context, so the page-GET uses
    // a benign placeholder. form_build_id is what we actually need; cookies
    // are session-anonymous.
    const res = await fetch(scheduleUrl(''), { headers: HEADERS }).catch(() => null);
    if (!res || !res.ok) return null;

    const html = await res.text().catch(() => '');
    const buildIdMatch = html.match(/name="form_build_id"\s+value="([^"]+)"/i);
    if (!buildIdMatch) return null;

    return {
      cookies: res.headers.get('set-cookie') ?? '',
      formBuildId: buildIdMatch[1],
    };
  },

  addressUrl: () => BASE_URL,
  parseAddresses: () => [],

  collectionUrl: (address) =>
    scheduleUrl((address.postcode ?? '').trim().toUpperCase()),
  collectionRequestInit: (address, session) => ({
    method: 'POST',
    headers: {
      ...HEADERS,
      'Content-Type': 'application/x-www-form-urlencoded',
      ...(session.cookies ? { 'Cookie': session.cookies } : {}),
    },
    body: new URLSearchParams({
      uprn: address.uprn,
      form_build_id: session.formBuildId,
      form_id: 'localgov_waste_collection_address_select_form',
      op: 'Check this address',
    }).toString(),
  }),
  parseCollections: (html): BinCollection[] => {
    const out: BinCollection[] = [];
    const seen = new Set<string>();
    const sectionRe =
      /<(?:h[1-6]|td|div|li|p)[^>]*>([^<]{4,60})<\/(?:h[1-6]|td|div|li|p)>[\s\S]{0,400}?(\d{1,2}(?:st|nd|rd|th)?\s+[A-Z][a-z]+\s+\d{4})/gi;
    let m: RegExpExecArray | null;
    while ((m = sectionRe.exec(html)) !== null) {
      const labelRaw = m[1].trim().replace(/\s+/g, ' ');
      if (!/bin|caddy|recycl|food|garden|glass|waste|collection/i.test(labelRaw)) continue;
      const iso = parseDate(m[2]);
      if (!iso) continue;

      const bin_type = inferType(labelRaw);
      const key = `${iso}:${bin_type}`;
      if (seen.has(key)) continue;
      seen.add(key);

      out.push({
        bin_type,
        date: iso,
        colour: inferColour(labelRaw),
        frequency: bin_type === 'general' ? 'fortnightly' : 'weekly',
        notes: labelRaw,
      });
    }
    return out;
  },

  dedupe: false,
});

export const dumfriesGallowayAdapter: BinAdapter = {
  lookupAddresses: addressImpl.lookupAddresses,
  getCollections: sessionImpl.getCollections,
};

export { GSS_CODE as DUMFRIES_GALLOWAY_GSS_CODE };
