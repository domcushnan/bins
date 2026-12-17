/**
 * City of Wolverhampton Council bin day adapter.
 * GSS: E08000031
 *
 * Two-stage flow on wolverhampton.gov.uk:
 *   Address: Drupal FMN AJAX form
 *     1. GET /waste-and-recycling/bin-collection-dates for session cookie +
 *        form_build_id (pick the LAST one — there are multiple forms on
 *        the page and the FMN form is rendered last).
 *     2. POST ?ajax_form=1 with postcode + form_build_id → Drupal AJAX
 *        command array; the "insert" command's data contains the address
 *        <select> with UPRN options.
 *
 *   Collection: plain GET /find-my-nearest/{postcode}/{UPRN} → HTML
 *     with .jumbotron > .col-md-N blocks containing h3 (service) + h4 date.
 *     Until late 2026 the h4 read "Next date: May 14, 2026" in col-md-4;
 *     it is now a bare "December 23" (no year) in col-md-3.
 *
 * The session-priming applies only to the address-lookup; collection
 * lookup needs no session at all. We thread session through sessionFlowAdapter
 * anyway — it's cheap and keeps the contract uniform.
 */

import type { BinAdapter } from './base';
import type { BinAddress, BinCollection } from '../types';
import { sessionFlowAdapter } from '../factories/session-flow';
import { dedupeCollections } from '../parsing';

const GSS_CODE = 'E08000031';
const BASE_URL = 'https://www.wolverhampton.gov.uk';
const BIN_PAGE = '/waste-and-recycling/bin-collection-dates';

interface WolverSession {
  cookie: string;
  formBuildId: string;
}

async function acquireSession(): Promise<WolverSession | null> {
  const res = await fetch(`${BASE_URL}${BIN_PAGE}`, {
    headers: { 'Accept': 'text/html,application/xhtml+xml,*/*;q=0.9' },
  }).catch(() => null);
  if (!res || !res.ok) return null;

  const cookie = (res.headers.get('set-cookie') ?? '').split(';')[0] ?? '';
  const html = await res.text().catch(() => '');
  // Multiple forms on the page; the FMN form's build_id is the LAST one.
  const ids = [...html.matchAll(/name="form_build_id" value="([^"]+)"/g)];
  const formBuildId = ids.length > 0 ? ids[ids.length - 1][1] : '';
  return formBuildId ? { cookie, formBuildId } : null;
}

const BIN_TYPE_PATTERNS: ReadonlyArray<readonly [RegExp, BinCollection['bin_type']]> = [
  [/recycl|purple/i, 'recycling'],
  [/food/i, 'food'],
  [/garden|green\s*waste/i, 'garden'],
  [/glass/i, 'glass'],
  [/general|residual|refuse|black|grey|rubbish|domestic/i, 'general'],
];

function inferBinType(text: string): BinCollection['bin_type'] {
  for (const [re, t] of BIN_TYPE_PATTERNS) if (re.test(text)) return t;
  return 'other';
}

function inferColour(text: string): string {
  if (/purple/i.test(text)) return 'purple';
  if (/black/i.test(text)) return 'black';
  if (/green/i.test(text)) return 'green';
  if (/blue/i.test(text)) return 'blue';
  if (/brown/i.test(text)) return 'brown';
  if (/recycl/i.test(text)) return 'purple'; // Wolverhampton recycling = purple bin
  if (/general|refuse|domestic/i.test(text)) return 'black';
  if (/garden/i.test(text)) return 'green';
  return 'unknown';
}

const MONTHS: Record<string, string> = {
  january: '01', february: '02', march: '03', april: '04',
  may: '05', june: '06', july: '07', august: '08',
  september: '09', october: '10', november: '11', december: '12',
};

/**
 * Parse a Wolverhampton date heading. The page used to show
 * "Next date: May 14, 2026"; since late 2026 it shows a bare "December 23"
 * with no year. Without a year we take the next occurrence on/after today.
 */
export function parseWolverhamptonDate(raw: string, today: Date = new Date()): string | null {
  const text = raw.replace(/^\s*Next date:\s*/i, '').trim();
  const m = text.match(/^([A-Za-z]+)\s+(\d{1,2})(?:st|nd|rd|th)?(?:,?\s+(\d{4}))?$/);
  if (!m) return null;
  const mo = MONTHS[m[1].toLowerCase()];
  if (!mo) return null;
  const dd = m[2].padStart(2, '0');
  if (m[3]) return `${m[3]}-${mo}-${dd}`;
  const todayIso = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;
  for (const y of [today.getFullYear(), today.getFullYear() + 1]) {
    const iso = `${y}-${mo}-${dd}`;
    if (iso >= todayIso) return iso;
  }
  return null;
}

/** Parse the find-my-nearest results page into collections. */
export function parseWolverhamptonCollections(html: string, today: Date = new Date()): BinCollection[] {
  // The bin block is the first jumbotron; councillor/ward info (which also
  // uses col-md-* + h3/h4) follows it — keep it out of scope.
  const start = html.search(/<div[^>]*class="[^"]*jumbotron[^"]*"/i);
  if (start < 0) return [];
  let scope = html.slice(start);
  const end = scope.search(/councillors-information|<div[^>]*class="[^"]*jumbotron[^"]*cwc-change/i);
  if (end > 0) scope = scope.slice(0, end);

  const out: BinCollection[] = [];
  // One block per service: col-md-4 historically, col-md-3 since late 2026.
  const blockRe = /<div[^>]*class="[^"]*\bcol-(?:xs|sm|md|lg)-\d+[^"]*"[^>]*>([\s\S]*?)<\/div>/gi;
  let bm: RegExpExecArray | null;
  while ((bm = blockRe.exec(scope)) !== null) {
    const block = bm[1];
    const h3m = block.match(/<h3[^>]*>([\s\S]*?)<\/h3>/i);
    if (!h3m) continue;
    const serviceName = h3m[1].replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim();

    const h4re = /<h4[^>]*>([\s\S]*?)<\/h4>/gi;
    let hm: RegExpExecArray | null;
    let iso: string | null = null;
    while ((hm = h4re.exec(block)) !== null) {
      const text = hm[1].replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim();
      iso = parseWolverhamptonDate(text, today);
      if (iso) break;
    }
    if (!iso) continue;

    out.push({
      bin_type: serviceName ? inferBinType(serviceName) : 'other',
      date: iso,
      colour: serviceName ? inferColour(serviceName) : 'unknown',
      frequency: /food/i.test(serviceName) ? 'weekly' : 'fortnightly',
      ...(serviceName ? { notes: serviceName } : {}),
    });
  }
  return dedupeCollections(out);
}

const sessionImpl = sessionFlowAdapter<WolverSession>({
  gss_code: GSS_CODE,
  acquireSession,

  addressUrl: () => `${BASE_URL}${BIN_PAGE}?ajax_form=1`,
  addressRequestInit: (postcode, session) => ({
    method: 'POST',
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8',
      'X-Requested-With': 'XMLHttpRequest',
      'Accept': 'application/json, */*',
      'Cookie': session.cookie,
      'Referer': `${BASE_URL}${BIN_PAGE}`,
    },
    body: new URLSearchParams({
      postcode,
      op: 'Look up address',
      form_build_id: session.formBuildId,
      form_id: 'cwc_find_my_nearest_search',
      _triggering_element_name: 'op',
      _triggering_element_value: 'Look up address',
    }).toString(),
  }),
  parseAddresses: (text, postcode): BinAddress[] => {
    let commands: Array<{ command: string; data?: string }>;
    try { commands = JSON.parse(text); } catch { return []; }

    const insertCmd = commands.find(c => c.command === 'insert' && c.data?.includes('edit-uprn'));
    if (!insertCmd?.data) return [];

    const out: BinAddress[] = [];
    const re = /<option\s+value="(\d+)"[^>]*>([\s\S]*?)<\/option>/gi;
    let m: RegExpExecArray | null;
    while ((m = re.exec(insertCmd.data)) !== null) {
      const display = m[2].replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim();
      if (m[1] && display) out.push({ uprn: m[1], display, postcode });
    }
    return out;
  },

  collectionUrl: (address) => {
    const pc = encodeURIComponent(address.postcode.trim().toUpperCase().replace(/\s+/, ' '));
    return `${BASE_URL}/find-my-nearest/${pc}/${encodeURIComponent(address.uprn)}`;
  },
  collectionRequestInit: () => ({
    headers: { 'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8' },
  }),
  parseCollections: (html): BinCollection[] => parseWolverhamptonCollections(html),

  dedupe: false,
});

export const wolverhamptonAdapter: BinAdapter = sessionImpl;

export { GSS_CODE as WOLVERHAMPTON_GSS_CODE };
