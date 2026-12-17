/**
 * Bristol City Council bin day adapter.
 * GSS: E06000023
 *
 * waste.bristol.gov.uk "collection day finder" (moved under
 * /collection-day-finder/ in late 2026 and now CSRF-protected):
 *   GET  /collection-day-finder            → JSESSIONID cookie + _csrf token
 *   POST /collection-day-finder/choose-an-address {_csrf, postcode}
 *     → <select name="gazId"> options with value=UPRN000000272771
 *   POST /collection-day-finder/your-collections {_csrf, postcode, gazId}
 *     → schedule HTML keyed by container span IDs
 *       (e.g. blackWheelieBin180LitresContainerName +
 *        blackWheelieBin180LitresNextCollectionDate)
 *
 * The your-collections POST works in a fresh session (no need to repeat the
 * address step). Non-collectable properties (e.g. offices) redirect back to
 * choose-an-address, which we surface as an empty schedule.
 */

import type { BinAdapter } from './base';
import type { BinAddress, BinCollection } from '../types';
import { dedupeCollections } from '../parsing';

const GSS_CODE = 'E06000023';
const BASE_URL = 'https://waste.bristol.gov.uk';
const FINDER_URL = `${BASE_URL}/collection-day-finder`;

const BROWSER_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 ' +
  '(KHTML, like Gecko) Chrome/134.0.0.0 Safari/537.36';

const COMMON_HEADERS = {
  'User-Agent': BROWSER_UA,
  'Referer': `${FINDER_URL}`,
  'Accept-Language': 'en-GB,en;q=0.9',
};

interface BristolSession { cookies: string; csrf: string }

const BIN_TYPE_MAP: Array<[RegExp, BinCollection['bin_type']]> = [
  [/food/i, 'food'],
  [/garden/i, 'garden'],
  [/glass/i, 'glass'],
  [/clinical/i, 'clinical'],
  [/recycl/i, 'recycling'],
  [/rubbish|refuse|general|black/i, 'general'],
];

const COLOUR_MAP: Array<[RegExp, string]> = [
  [/food/i, 'green'],
  [/garden/i, 'green'],
  [/glass/i, 'clear'],
  [/recycl/i, 'blue'],
  [/rubbish|refuse|general|black/i, 'black'],
];

function inferBinType(l: string): BinCollection['bin_type'] {
  for (const [re, type] of BIN_TYPE_MAP) if (re.test(l)) return type;
  return 'other';
}
function inferColour(l: string): string {
  for (const [re, c] of COLOUR_MAP) if (re.test(l)) return c;
  return 'unknown';
}

const MONTHS: Record<string, number> = {
  january: 1, february: 2, march: 3, april: 4,
  may: 5, june: 6, july: 7, august: 8,
  september: 9, october: 10, november: 11, december: 12,
};

function parseDisplayDate(raw: string): string | null {
  const m = raw.match(/(\d{1,2})\s+([A-Za-z]+)\s+(\d{4})/);
  if (m) {
    const moNum = MONTHS[m[2].toLowerCase()];
    if (!moNum) return null;
    return `${m[3]}-${String(moNum).padStart(2, '0')}-${m[1].padStart(2, '0')}`;
  }
  const n = raw.match(/(\d{1,2})\s+([A-Za-z]+)/);
  if (n) {
    const moNum = MONTHS[n[2].toLowerCase()];
    if (!moNum) return null;
    const day = parseInt(n[1], 10);
    const today = new Date();
    let year = today.getFullYear();
    if (moNum < today.getMonth() + 1 ||
        (moNum === today.getMonth() + 1 && day < today.getDate())) {
      year += 1;
    }
    return `${year}-${String(moNum).padStart(2, '0')}-${n[1].padStart(2, '0')}`;
  }
  return null;
}

function collectCookies(res: Response): string {
  const h = res.headers as Headers & { getSetCookie?: () => string[] };
  const list = typeof h.getSetCookie === 'function'
    ? h.getSetCookie()
    : (h.get('set-cookie') ?? '').split(/,(?=\s*[A-Za-z0-9_]+=)/);
  return list.map(c => c.split(';')[0].trim()).filter(Boolean).join('; ');
}

function extractCsrf(html: string): string | null {
  return html.match(/name="_csrf"\s+value="([^"]+)"/)?.[1] ?? null;
}

async function startSession(): Promise<BristolSession | null> {
  const res = await fetch(FINDER_URL, {
    headers: { ...COMMON_HEADERS, 'Accept': 'text/html,application/xhtml+xml' },
  }).catch(() => null);
  if (!res || !res.ok) return null;
  const html = await res.text().catch(() => '');
  const csrf = extractCsrf(html);
  if (!csrf) return null;
  return { cookies: collectCookies(res), csrf };
}

async function postForm(
  path: string,
  session: BristolSession,
  fields: Record<string, string>,
): Promise<Response | null> {
  return fetch(`${FINDER_URL}/${path}`, {
    method: 'POST',
    headers: {
      ...COMMON_HEADERS,
      'Content-Type': 'application/x-www-form-urlencoded',
      'Accept': 'text/html,application/xhtml+xml',
      'Origin': BASE_URL,
      ...(session.cookies ? { 'Cookie': session.cookies } : {}),
    },
    body: new URLSearchParams({ _csrf: session.csrf, ...fields }).toString(),
    redirect: 'manual',
  }).catch(() => null);
}

function decodeEntities(s: string): string {
  return s
    .replace(/&amp;/g, '&')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/\s+/g, ' ')
    .trim();
}

export function parseBristolAddresses(html: string, postcode: string): BinAddress[] {
  const out: BinAddress[] = [];
  const re = /<option\s+value=["']?(UPRN\d+)["']?[^>]*>([^<]+)<\/option>/gi;
  let m: RegExpExecArray | null;
  while ((m = re.exec(html)) !== null) {
    const uprn = m[1];
    const display = decodeEntities(m[2]);
    if (uprn && display) out.push({ uprn, display, postcode });
  }
  return out;
}

export function parseBristolCollections(html: string): BinCollection[] {
  const out: BinCollection[] = [];
  const nameRe = /id="([A-Za-z0-9]+)ContainerName"[^>]*>([\s\S]*?)<\/span>/gi;
  let m: RegExpExecArray | null;
  while ((m = nameRe.exec(html)) !== null) {
    const prefix = m[1];
    const label = m[2].replace(/<[^>]+>/g, '').trim();
    if (!label) continue;

    const dateRe = new RegExp(
      `id="${prefix}NextCollectionDate"[^>]*>([\\s\\S]*?)<\\/span>`,
      'i',
    );
    const dateMatch = html.match(dateRe);
    if (!dateMatch) continue;

    const iso = parseDisplayDate(dateMatch[1].replace(/<[^>]+>/g, '').trim());
    if (!iso) continue;

    const bin_type = inferBinType(label);
    out.push({
      bin_type,
      date: iso,
      colour: inferColour(label),
      frequency: bin_type === 'food' || bin_type === 'recycling' ? 'weekly' : 'fortnightly',
      notes: label,
    });
  }
  return dedupeCollections(out).sort((a, b) => a.date.localeCompare(b.date));
}

export const bristolAdapter: BinAdapter = {
  async lookupAddresses(postcode: string): Promise<BinAddress[]> {
    const pc = postcode.trim().toUpperCase().replace(/\s+/g, ' ');
    const session = await startSession();
    if (!session) {
      console.error(`[bristol:${GSS_CODE}] could not start finder session`);
      return [];
    }
    const res = await postForm('choose-an-address', session, { postcode: pc });
    if (!res || !res.ok) {
      console.error(`[bristol:${GSS_CODE}] address lookup HTTP ${res?.status ?? 'error'}`);
      return [];
    }
    return parseBristolAddresses(await res.text().catch(() => ''), pc);
  },

  async getCollections(address: BinAddress): Promise<BinCollection[]> {
    const session = await startSession();
    if (!session) return [];
    const res = await postForm('your-collections', session, {
      postcode: address.postcode,
      gazId: address.uprn,
    });
    // A 302 back to choose-an-address means the property has no collections.
    if (!res || !res.ok) return [];
    return parseBristolCollections(await res.text().catch(() => ''));
  },
};

export { GSS_CODE as BRISTOL_GSS_CODE };
