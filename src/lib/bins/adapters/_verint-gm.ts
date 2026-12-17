/**
 * Shared Verint eForms API utility for Greater Manchester councils.
 *
 * Multiple GM councils (Bolton, Manchester) use the Verint Cloud Services
 * eForms platform at:
 *   https://{council}.form.uk.empro.verintcloudservices.com/
 *
 * Correct auth flow (discovered by intercepting browser requests):
 *   1. GET /api/citizen?archived=Y&preview=false&locale=en
 *      → response header: Authorization: kdf-{uuid}  (auth token 1)
 *
 *   2. GET /api/form/{formName}?preview=false&locale=en
 *      Header: Authorization: {auth1}
 *      → response header: Authorization: kdf-{uuid}  (auth token 2)
 *
 *   3. Address lookup (council-specific — widget or custom action)
 *      Header: Authorization: {auth2}
 *      → response header: Authorization: kdf-{uuid}  (auth token 3)
 *      → Verint property ID (NOT the OS UPRN)
 *
 *   4. POST /api/setobjectid?objecttype=property&objectid={verintId}&loaddata=true
 *      Header: Authorization: {auth3}  —  NO request body
 *      → response header: Authorization: kdf-{uuid}  (auth token 4)
 *      → response body: {profileData: {'property-UPRN': '<os-uprn>', ...}}
 *
 *   5. Custom collection-dates action (council-specific)
 *      Header: Authorization: {auth4}
 *      Body includes OS UPRN (from step 4) and date range
 *      → HTML or per-field data with upcoming collection dates
 *
 * Each step's Authorization response header must be used as the next step's
 * Authorization request header — it changes with every API call.
 */

import type { BinAddress, BinCollection } from '../types';

export const BROWSER_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 ' +
  '(KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36';

// ── Auth chain ────────────────────────────────────────────────────────────────

export interface VerintSession {
  auth: string;
  cookie: string;
}

/**
 * Perform the 2-step citizen + form auth handshake.
 * Returns the Authorization token to use for subsequent requests.
 */
export async function getVerintSession(
  subdomain: string,
  formName: string,
): Promise<VerintSession | null> {
  const base = `https://${subdomain}.form.uk.empro.verintcloudservices.com`;
  try {
    // Step 1: citizen
    const r1 = await fetch(`${base}/api/citizen?archived=Y&preview=false&locale=en`, {
      headers: { 'User-Agent': BROWSER_UA, 'Accept': 'application/json' },
    });
    const auth1 = r1.headers.get('authorization');
    const cookie = r1.headers.get('set-cookie')?.split(';')[0] ?? '';
    if (!auth1) return null;

    // Step 2: form
    const r2 = await fetch(`${base}/api/form/${formName}?preview=false&locale=en`, {
      headers: { 'User-Agent': BROWSER_UA, 'Accept': 'application/json', 'Authorization': auth1, 'Cookie': cookie },
    });
    const auth2 = r2.headers.get('authorization');
    if (!auth2) return null;

    return { auth: auth2, cookie };
  } catch {
    return null;
  }
}

/**
 * POST /api/setobjectid?objecttype=property&objectid={verintId}&loaddata=true
 * Returns {osUprn, auth} where osUprn is the OS UPRN from profileData.
 * The Verint property ID differs from the OS UPRN — setobjectid resolves it.
 */
export async function verintSetObjectId(
  subdomain: string,
  verintId: string,
  auth: string,
  cookie: string,
): Promise<{ osUprn: string; auth: string } | null> {
  const base = `https://${subdomain}.form.uk.empro.verintcloudservices.com`;
  try {
    const res = await fetch(
      `${base}/api/setobjectid?objecttype=property&objectid=${encodeURIComponent(verintId)}&loaddata=true`,
      {
        method: 'POST',
        headers: { 'User-Agent': BROWSER_UA, 'Accept': 'application/json', 'Authorization': auth, 'Cookie': cookie },
        // No body — params are in the query string
      },
    );
    const newAuth = res.headers.get('authorization') ?? auth;
    if (!res.ok) return null;
    const json = await res.json() as { profileData?: Record<string, string> };
    const osUprn = json.profileData?.['property-UPRN'] ?? '';
    return osUprn ? { osUprn, auth: newAuth } : null;
  } catch {
    return null;
  }
}

// ── Type maps ─────────────────────────────────────────────────────────────────

const BIN_TYPE_MAP: Array<[RegExp, BinCollection['bin_type']]> = [
  [/recycl.*food|food.*recycl/i, 'recycling'],
  [/recycl/i, 'recycling'],
  [/food/i, 'food'],
  [/garden|green\s*waste/i, 'garden'],
  [/glass/i, 'glass'],
  [/clinical|medical/i, 'clinical'],
  [/general|residual|refuse|black|grey|wheelie|rubbish|non.recycl/i, 'general'],
  [/blue|paper|card|pulp/i, 'recycling'],
  [/brown|commingled/i, 'recycling'],
  [/green.*bin/i, 'garden'],
];

export function inferBinType(text: string): BinCollection['bin_type'] {
  for (const [re, type] of BIN_TYPE_MAP) {
    if (re.test(text)) return type;
  }
  return 'other';
}

const COLOUR_MAP: Array<[RegExp, string]> = [
  [/black/i, 'black'],
  [/blue/i, 'blue'],
  [/green/i, 'green'],
  [/brown/i, 'brown'],
  [/purple/i, 'purple'],
  [/red/i, 'red'],
  [/yellow/i, 'yellow'],
  [/silver|grey|gray/i, 'grey'],
  [/orange/i, 'orange'],
  [/beige/i, 'beige'],
  [/burgundy/i, 'burgundy'],
];

export function inferColour(text: string): string {
  for (const [re, colour] of COLOUR_MAP) {
    if (re.test(text)) return colour;
  }
  return 'unknown';
}

// ── Date parsing ──────────────────────────────────────────────────────────────

const MONTHS: Record<string, string> = {
  january: '01', february: '02', march: '03', april: '04',
  may: '05', june: '06', july: '07', august: '08',
  september: '09', october: '10', november: '11', december: '12',
  jan: '01', feb: '02', mar: '03', apr: '04',
  jun: '06', jul: '07', aug: '08',
  sep: '09', oct: '10', nov: '11', dec: '12',
};

export function parseUkDate(raw: string): string | null {
  // "Wednesday, 14 May 2026" or "14 May 2026" or "14th May 2026" or "Monday, 8 Jun 2026"
  const m = raw.match(/(\d{1,2})(?:st|nd|rd|th)?,?\s+([A-Za-z]+)\s+(\d{4})/i);
  if (m) {
    const moNum = MONTHS[m[2].toLowerCase()];
    if (moNum) return `${m[3]}-${moNum}-${m[1].padStart(2, '0')}`;
  }
  // "14/05/2026"
  const s = raw.match(/(\d{1,2})\/(\d{1,2})\/(\d{4})/);
  if (s) return `${s[3]}-${s[2].padStart(2, '0')}-${s[1].padStart(2, '0')}`;
  return null;
}

// ── Bolton HTML parser ────────────────────────────────────────────────────────

/**
 * Parse Bolton's collection_dates HTML snippet.
 *
 * Format:
 *   <div style="overflow:auto">
 *     <strong>240L beige recycling bin:</strong>
 *     <ul><li>Monday 11 May 2026</li>...</ul>
 *   </div>
 */
export function parseVerintHtml(html: string): BinCollection[] {
  const collections: BinCollection[] = [];
  const blockRe = /<strong[^>]*>([\s\S]*?)<\/strong>([\s\S]*?)(?=<strong|$)/gi;
  let bm: RegExpExecArray | null;

  while ((bm = blockRe.exec(html)) !== null) {
    const rawType = bm[1].replace(/<[^>]+>/g, '').replace(/:$/, '').trim();
    const blockBody = bm[2];
    const bin_type = inferBinType(rawType);
    const colour = inferColour(rawType);
    const liRe = /<li[^>]*>([\s\S]*?)<\/li>/gi;
    let lm: RegExpExecArray | null;
    while ((lm = liRe.exec(blockBody)) !== null) {
      const dateText = lm[1].replace(/<[^>]+>/g, '').trim();
      const iso = parseUkDate(dateText);
      if (iso) collections.push({ bin_type, date: iso, colour, frequency: 'fortnightly', notes: rawType });
    }
  }

  const seen = new Set<string>();
  return collections.filter(c => {
    const key = `${c.date}:${c.bin_type}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

// ── Manchester response parser ────────────────────────────────────────────────

/**
 * Manchester's bin_checker-get_bin_col_info returns per-bin HTML fields:
 *   ahtm_dates_black_bin      → "Your next collections are: <ul><li>Monday, 11 May 2026</li>...</ul>"
 *   ahtm_dates_brown_commingled_bin
 *   ahtm_dates_blue_pulpable_bin
 *   ahtm_dates_green_bin      (optional, garden waste)
 */
const MANCHESTER_BIN_FIELDS: Array<{ key: string; bin_type: BinCollection['bin_type']; colour: string; notes: string }> = [
  { key: 'ahtm_dates_black_bin',            bin_type: 'general',   colour: 'grey',  notes: 'Grey/black bin' },
  { key: 'ahtm_dates_brown_commingled_bin', bin_type: 'recycling', colour: 'brown', notes: 'Brown commingled recycling' },
  { key: 'ahtm_dates_blue_pulpable_bin',    bin_type: 'recycling', colour: 'blue',  notes: 'Blue pulpable bin (paper/card)' },
  { key: 'ahtm_dates_green_bin',            bin_type: 'garden',    colour: 'green', notes: 'Green garden bin' },
];

export function parseManchesterData(data: Record<string, unknown>): BinCollection[] {
  const collections: BinCollection[] = [];
  const seen = new Set<string>();

  for (const { key, bin_type, colour, notes } of MANCHESTER_BIN_FIELDS) {
    const html = (data[key] as string | undefined) ?? '';
    if (!html) continue;
    // Extract <li> date strings
    const liRe = /<li[^>]*>([\s\S]*?)<\/li>/gi;
    let lm: RegExpExecArray | null;
    while ((lm = liRe.exec(html)) !== null) {
      const dateText = lm[1].replace(/<[^>]+>/g, '').trim();
      const iso = parseUkDate(dateText);
      if (iso) {
        const k = `${iso}:${bin_type}`;
        if (!seen.has(k)) {
          seen.add(k);
          collections.push({ bin_type, date: iso, colour, frequency: 'fortnightly', notes });
        }
      }
    }
  }

  return collections.sort((a, b) => a.date.localeCompare(b.date));
}

// ── Shared address-lookup helper ──────────────────────────────────────────────

export function mapVerintAddresses(
  results: Array<{ value?: string; label?: string }>,
  postcode: string,
): BinAddress[] {
  return results
    .filter(r => r.value && r.label)
    .map(r => ({
      uprn: r.value!,
      display: r.label!,
      postcode: postcode.trim().toUpperCase(),
    }));
}

// ── Legacy export kept for any external callers ───────────────────────────────

/** @deprecated Use getVerintSession instead */
export async function getVerintSessionCookie(subdomain: string, formName: string): Promise<string> {
  const session = await getVerintSession(subdomain, formName);
  return session?.cookie ?? '';
}
