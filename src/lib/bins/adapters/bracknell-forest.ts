/**
 * Bracknell Forest Council bin day adapter.
 * GSS: E06000036
 *
 * Self-service portal (selfservice.mybfc.bracknell-forest.gov.uk).
 *   GET  /w/webpage/waste-collection-days → cookies + var CSRF = '…' in JS.
 *   POST same URL with widget_action=handle_event & form_check_ajax=<csrf>:
 *     code_action=find_addresses, code_params={"search":pc}
 *       → { response: { addresses: { items: [{ Id, Description }] } } }
 *     code_action=find_rounds, code_params={"addressId":id}
 *       → { response: { collections: [{ round, upcomingCollections }] } }
 *
 * Wired via sessionFlowAdapter where acquireSession captures the
 * cookies + CSRF; the same POST template is reused for both calls.
 */

import type { BinAddress, BinCollection } from '../types';
import { sessionFlowAdapter } from '../factories/session-flow';

const GSS_CODE = 'E06000036';
const BASE_URL = 'https://selfservice.mybfc.bracknell-forest.gov.uk';
const PAGE_PATH = '/w/webpage/waste-collection-days';
const ACTION_PATH =
  PAGE_PATH +
  '?webpage_subpage_id=PAG0000570FEFFB1' +
  '&webpage_token=390170046582b0e3d7ca68ef1d6b4829ccff0b1ae9c531047219c6f9b5295738' +
  '&widget_action=handle_event';

const ACTION_CELL_ID = 'PCL0003988FEFFB1';
const ACTION_PAGE_ID = 'PAG0000570FEFFB1';

const BROWSER_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 ' +
  '(KHTML, like Gecko) Chrome/134.0.0.0 Safari/537.36';

interface BFSession { cookies: string; csrf: string }

interface BFAddressResponse {
  response?: { addresses?: { items?: Array<{ Id: string; Description: string }> } };
}

interface BFCollectionResponse {
  response?: { collections?: Array<{ round: string; upcomingCollections: string[] }> };
}

const BIN_TYPE_MAP: Array<[RegExp, BinCollection['bin_type']]> = [
  [/food/i, 'food'],
  [/garden/i, 'garden'],
  [/glass/i, 'glass'],
  [/recycl/i, 'recycling'],
  [/rubbish|general|residual/i, 'general'],
];

const COLOUR_MAP: Array<[RegExp, string]> = [
  [/food/i, 'brown'],
  [/garden/i, 'green'],
  [/recycl/i, 'blue'],
  [/rubbish|general/i, 'black'],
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
};

function parseCollectionDate(raw: string): string | null {
  const m = raw.match(/(\d{1,2})\s+([a-z]+)\s+(\d{4})/i);
  if (!m) return null;
  const moNum = MONTHS[m[2].toLowerCase()];
  return moNum ? `${m[3]}-${moNum}-${m[1].padStart(2, '0')}` : null;
}

function sessionStorage(): string {
  return JSON.stringify({
    [PAGE_PATH]: {},
    '_global': {
      destination_stack: [PAGE_PATH.slice(1)],
      last_context_record_id: '86086077',
    },
  });
}

function actionBody(
  csrf: string,
  codeAction: string,
  codeParams: Record<string, unknown>,
): string {
  return new URLSearchParams({
    code_action: codeAction,
    code_params: JSON.stringify(codeParams),
    _session_storage: sessionStorage(),
    action_cell_id: ACTION_CELL_ID,
    action_page_id: ACTION_PAGE_ID,
    form_check_ajax: csrf,
  }).toString();
}

function actionHeaders(cookies: string): Record<string, string> {
  return {
    'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8',
    'Accept': 'application/json, text/javascript, */*; q=0.01',
    'X-Requested-With': 'XMLHttpRequest',
    'Origin': BASE_URL,
    'Referer': `${BASE_URL}${PAGE_PATH}`,
    'User-Agent': BROWSER_UA,
    ...(cookies ? { 'Cookie': cookies } : {}),
  };
}

export const bracknellForestAdapter = sessionFlowAdapter<BFSession>({
  gss_code: GSS_CODE,
  acquireSession: async (): Promise<BFSession | null> => {
    const res = await fetch(`${BASE_URL}${PAGE_PATH}`, {
      headers: {
        'User-Agent': BROWSER_UA,
        'Accept': 'text/html,application/xhtml+xml,*/*',
      },
    }).catch(() => null);
    if (!res || !res.ok) return null;

    const rawCookies =
      (res.headers as { getSetCookie?: () => string[] }).getSetCookie?.() ??
      [res.headers.get('set-cookie') ?? ''].filter(Boolean);
    const cookies = rawCookies
      .join('; ')
      .split(';')
      .filter(p => p.includes('=') && !/(path|domain|expires|secure|httponly|samesite)/i.test(p.trim()))
      .map(p => p.trim())
      .join('; ');

    const html = await res.text().catch(() => '');
    const csrf = html.match(/var\s+CSRF\s*=\s*(['"])(.*?)\1/)?.[2];
    if (!csrf) return null;

    return { cookies, csrf };
  },

  addressUrl: () => `${BASE_URL}${ACTION_PATH}`,
  addressRequestInit: (postcode, session) => ({
    method: 'POST',
    headers: actionHeaders(session.cookies),
    body: actionBody(session.csrf, 'find_addresses', { search: postcode }),
  }),
  parseAddresses: (text, postcode): BinAddress[] => {
    let data: BFAddressResponse;
    try { data = JSON.parse(text) as BFAddressResponse; } catch { return []; }

    const items = data?.response?.addresses?.items;
    if (!Array.isArray(items)) return [];

    return items
      .filter(item => item.Id)
      .map(item => ({
        uprn: item.Id,
        display: item.Description,
        postcode,
      }));
  },

  collectionUrl: () => `${BASE_URL}${ACTION_PATH}`,
  collectionRequestInit: (address, session) => ({
    method: 'POST',
    headers: actionHeaders(session.cookies),
    body: actionBody(session.csrf, 'find_rounds', { addressId: address.uprn }),
  }),
  parseCollections: (text): BinCollection[] => {
    let data: BFCollectionResponse;
    try { data = JSON.parse(text) as BFCollectionResponse; } catch { return []; }

    const rounds = data?.response?.collections;
    if (!Array.isArray(rounds)) return [];

    const out: BinCollection[] = [];
    const seen = new Set<string>();
    for (const round of rounds) {
      const bin_type = inferBinType(round.round);
      const colour = inferColour(round.round);
      const frequency: BinCollection['frequency'] =
        bin_type === 'food' ? 'weekly' : 'fortnightly';

      for (const dateStr of round.upcomingCollections) {
        const iso = parseCollectionDate(dateStr);
        if (!iso) continue;
        const key = `${iso}:${bin_type}`;
        if (seen.has(key)) continue;
        seen.add(key);
        out.push({ bin_type, date: iso, colour, frequency, notes: round.round });
      }
    }
    out.sort((a, b) => a.date.localeCompare(b.date));
    return out;
  },

  dedupe: false,
});

export { GSS_CODE as BRACKNELL_FOREST_GSS_CODE };
