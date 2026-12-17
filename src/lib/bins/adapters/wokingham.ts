/**
 * Wokingham Borough Council bin day adapter.
 * GSS: E06000041
 *
 * Drupal waste-collection form (3 hops per lookup). Renamed in late 2026:
 * form_id waste_collection_api_form, fields postcode_search / address_options
 * (previously waste_recycling_information with *_csv field names).
 *   GET portal → form_build_id + session cookie
 *   POST postcode → addresses + a fresh form_build_id
 *   POST selected address (collection lookup only) → schedule HTML
 *
 * Hybrid: hand-rolled lookupAddresses does steps 1-2 directly.
 * sessionFlowAdapter handles the collection lookup; acquireSession runs
 * steps 1-2 (re-POSTing the postcode for a fresh buildId) and stores the
 * cookies + buildId; collectionRequestInit POSTs address selection.
 */

import type { BinAdapter } from './base';
import type { BinAddress, BinCollection } from '../types';
import { sessionFlowAdapter } from '../factories/session-flow';

export const GSS_CODE = 'E06000041';

const PORTAL_URL =
  'https://www.wokingham.gov.uk/rubbish-and-recycling/waste-collection/find-your-bin-collection-day';
const FORM_ID = 'waste_collection_api_form';

const BROWSER_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 ' +
  '(KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36';

interface WokSession { cookies: string; buildId: string; postcode: string }

const BIN_TYPE_MAP: Array<[RegExp, BinCollection['bin_type']]> = [
  [/food/i, 'food'],
  [/garden/i, 'garden'],
  [/glass/i, 'glass'],
  [/recycl/i, 'recycling'],
  [/household|refuse|general|rubbish|residual/i, 'general'],
];

const COLOUR_MAP: Array<[RegExp, string]> = [
  [/food/i, 'brown'],
  [/garden/i, 'green'],
  [/recycl/i, 'blue'],
  [/household|refuse|general/i, 'black'],
];

function inferBinType(label: string): BinCollection['bin_type'] {
  for (const [re, type] of BIN_TYPE_MAP) if (re.test(label)) return type;
  return 'other';
}
function inferColour(label: string): string {
  for (const [re, c] of COLOUR_MAP) if (re.test(label)) return c;
  return 'unknown';
}

function parseDate(raw: string): string | null {
  const m = raw.match(/(\d{1,2})\/(\d{1,2})\/(\d{4})/);
  return m ? `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}` : null;
}

function extractFormBuildId(html: string): string | null {
  // Scope to the waste form: the page also carries a site-search form.
  const form = html.match(/<form[^>]+id="waste-collection-api-form"[\s\S]*?<\/form>/i)?.[0] ?? html;
  return form.match(/name="form_build_id"\s+value="([^"]+)"/)?.[1] ?? null;
}

function buildFormBody(params: Record<string, string>): string {
  return Object.entries(params)
    .map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(v)}`)
    .join('&');
}

async function fetchPage(cookie?: string): Promise<{ html: string; cookie: string } | null> {
  const res = await fetch(PORTAL_URL, {
    headers: {
      'User-Agent': BROWSER_UA,
      'Accept': 'text/html,application/xhtml+xml',
      ...(cookie ? { 'Cookie': cookie } : {}),
    },
    redirect: 'follow',
  }).catch(() => null);
  if (!res || !res.ok) return null;
  const html = await res.text().catch(() => '');
  const sessionCookie =
    cookie ?? (res.headers.get('set-cookie')?.match(/SESS\w+=[^;]+/)?.[0] ?? '');
  return { html, cookie: sessionCookie };
}

async function postForm(
  body: string,
  cookie: string,
): Promise<{ html: string; cookie: string } | null> {
  const res = await fetch(PORTAL_URL, {
    method: 'POST',
    headers: {
      'User-Agent': BROWSER_UA,
      'Content-Type': 'application/x-www-form-urlencoded',
      'Accept': 'text/html,application/xhtml+xml',
      'Referer': PORTAL_URL,
      'Cookie': cookie,
    },
    body,
    redirect: 'follow',
  }).catch(() => null);
  if (!res || !res.ok) return null;
  const html = await res.text().catch(() => '');
  const newCookie = res.headers.get('set-cookie')?.match(/SESS\w+=[^;]+/)?.[0] ?? cookie;
  return { html, cookie: newCookie };
}

export function parseWokinghamSchedule(html: string): BinCollection[] {
  const out: BinCollection[] = [];
  const seen = new Set<string>();
  const cardRe =
    /<h3[^>]*>([\s\S]*?)<\/h3>[\s\S]*?<span[^>]*class="[^"]*card__date[^"]*"[^>]*>([\s\S]*?)<\/span>/gi;
  let cm: RegExpExecArray | null;
  while ((cm = cardRe.exec(html)) !== null) {
    const label = cm[1].replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim();
    const dateRaw = cm[2].replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim();
    if (/no collection/i.test(dateRaw) || /no collection/i.test(label)) continue;

    const iso = parseDate(dateRaw);
    if (!iso) continue;

    const bin_type = inferBinType(label);
    const key = `${iso}:${bin_type}`;
    if (seen.has(key)) continue;
    seen.add(key);

    out.push({
      bin_type,
      date: iso,
      colour: inferColour(label),
      frequency: 'fortnightly',
      notes: label,
    });
  }
  return out.sort((a, b) => a.date.localeCompare(b.date));
}

const sessionImpl = sessionFlowAdapter<WokSession>({
  gss_code: GSS_CODE,
  acquireSession: async (): Promise<WokSession | null> => {
    // The session is established without postcode context; address.postcode
    // is read on the per-call collectionRequestInit below.
    const page = await fetchPage();
    if (!page) return null;
    const buildId = extractFormBuildId(page.html);
    return buildId ? { cookies: page.cookie, buildId, postcode: '' } : null;
  },

  addressUrl: () => PORTAL_URL,
  parseAddresses: () => [],

  collectionUrl: () => PORTAL_URL,
  collectionRequestInit: () => undefined,
  parseCollections: async (_body, address, session): Promise<BinCollection[]> => {
    const pc = (address.postcode ?? '').trim().toUpperCase();

    // POST the postcode to get the fresh buildId on the address-selection page.
    const postRes = await postForm(
      buildFormBody({
        postcode_search: pc,
        op: 'Find Address',
        form_build_id: session.buildId,
        form_id: FORM_ID,
      }),
      session.cookies,
    );
    if (!postRes) return [];
    const buildId2 = extractFormBuildId(postRes.html) ?? session.buildId;

    // POST the chosen address to get the schedule HTML.
    const schedRes = await postForm(
      buildFormBody({
        postcode_search: pc,
        address_options: address.uprn,
        op: 'Show collection dates',
        form_build_id: buildId2,
        form_id: FORM_ID,
      }),
      postRes.cookie,
    );
    if (!schedRes) return [];

    return parseWokinghamSchedule(schedRes.html);
  },

  dedupe: false,
});

export const wokinghamAdapter: BinAdapter = {
  async lookupAddresses(postcode: string): Promise<BinAddress[]> {
    const pc = postcode.trim().toUpperCase();

    const page1 = await fetchPage();
    if (!page1) return [];
    const buildId = extractFormBuildId(page1.html);
    if (!buildId) return [];

    const page2 = await postForm(
      buildFormBody({
        postcode_search: pc,
        op: 'Find Address',
        form_build_id: buildId,
        form_id: FORM_ID,
      }),
      page1.cookie,
    );
    if (!page2) return [];

    const addresses: BinAddress[] = [];
    const optRe = /<option[^>]+value="(\d+)"[^>]*>([\s\S]*?)<\/option>/gi;
    let m: RegExpExecArray | null;
    while ((m = optRe.exec(page2.html)) !== null) {
      const id = m[1];
      const display = m[2].replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim();
      if (id && display && !display.toLowerCase().includes('select') && !display.toLowerCase().includes('choose')) {
        addresses.push({ uprn: id, display, postcode: pc });
      }
    }
    return addresses;
  },
  getCollections: sessionImpl.getCollections,
};

export { GSS_CODE as WOKINGHAM_GSS_CODE };
