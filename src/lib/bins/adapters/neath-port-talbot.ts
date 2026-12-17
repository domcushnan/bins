/**
 * Neath Port Talbot County Borough Council bin day adapter.
 * GSS: W06000012
 *
 * Custom Umbraco CMS with ASP.NET antiforgery — 3-step stateful HTML form:
 *   GET  /bin-day-finder → __RequestVerificationToken + ufprt hidden fields
 *                         + session cookie.
 *   POST same URL (multipart) with postcode → 302; the followed GET returns
 *        HTML with <select id="Address"> and a hidden Addresses JSON blob.
 *   POST same URL (multipart) with Address (UPRN) + Addresses blob + fresh
 *        token + ufprt → 302; followed GET returns schedule HTML keyed by
 *        <h2> date headings and bin cards.
 *
 * sessionFlowAdapter holds the initial cookies + tokens; address-lookup
 * POSTs the postcode (manual redirect) and async parseAddresses follows
 * the Location with merged cookies to read the dropdown. Collection-lookup
 * re-runs the postcode POST then async parseCollections continues to the
 * address POST and follows that to the schedule page.
 */

import type { BinAddress, BinCollection } from '../types';
import { sessionFlowAdapter } from '../factories/session-flow';

const GSS_CODE = 'W06000012';
const BASE_URL =
  'https://www.npt.gov.uk/bins-and-recycling/equipment-and-collections/bin-day-finder/';
const UA = 'Mozilla/5.0 (compatible; BinDayBot/1.0)';

interface NPTSession { cookies: string; token: string; ufprt: string }

function stripHtml(html: string): string {
  return html
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ')
    .replace(/&#xA0;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#x27;/g, "'")
    .replace(/&#\d+;/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function extractHidden(html: string, name: string): string {
  const re = new RegExp(`name="${name}"[^>]*value="([^"]*)"`, 's');
  return (
    re.exec(html)?.[1] ??
    new RegExp(`value="([^"]*)"[^>]*name="${name}"`, 's').exec(html)?.[1] ??
    ''
  );
}

function parseDateHeading(raw: string): string | null {
  const months: Record<string, number> = {
    january: 1, february: 2, march: 3, april: 4,
    may: 5, june: 6, july: 7, august: 8,
    september: 9, october: 10, november: 11, december: 12,
  };
  const clean = raw
    .replace(/&nbsp;/g, ' ')
    .replace(/&#\w+;/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  const m = clean.match(/(\d{1,2})\s+([A-Za-z]+)(?:\s+(\d{4}))?/);
  if (!m) return null;
  const day = parseInt(m[1], 10);
  const monthNum = months[m[2].toLowerCase()];
  if (!monthNum) return null;

  if (m[3]) {
    return `${m[3]}-${String(monthNum).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
  }
  const now = new Date();
  let year = now.getFullYear();
  const candidate = new Date(year, monthNum - 1, day);
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  if (candidate < today) year += 1;
  return `${year}-${String(monthNum).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

const TYPE_MAP: Array<[RegExp, BinCollection['bin_type']]> = [
  [/plastic|tin|can|aerosol|foil/i, 'recycling'],
  [/cardboard|carton|paper/i, 'recycling'],
  [/glass/i, 'glass'],
  [/food\s+waste|food/i, 'food'],
  [/garden\s+waste|garden/i, 'garden'],
  [/general|household|rubbish|refuse|black\s+bag/i, 'general'],
  [/clinical|medical/i, 'clinical'],
  [/recycl/i, 'recycling'],
];

function inferBinType(t: string): BinCollection['bin_type'] {
  for (const [re, type] of TYPE_MAP) if (re.test(t)) return type;
  return 'other';
}

const COLOUR_MAP: Array<[RegExp, string]> = [
  [/white\s+bag/i, 'white'],
  [/black\s+box|black\s+bag|black/i, 'black'],
  [/green\s+bin|green\s+bag|green/i, 'green'],
  [/brown/i, 'brown'],
  [/blue/i, 'blue'],
  [/purple/i, 'purple'],
  [/yellow/i, 'yellow'],
  [/grey|gray/i, 'grey'],
  [/orange/i, 'orange'],
  [/silver/i, 'silver'],
];

function inferColour(container: string, binName: string): string {
  const combined = `${container} ${binName}`;
  for (const [re, c] of COLOUR_MAP) if (re.test(combined)) return c;
  return 'unknown';
}

function mergeCookies(existing: string, setCookie: string): string {
  const current = new Map<string, string>();
  for (const pair of existing.split(/;\s*/)) {
    const [k, v] = pair.split('=');
    if (k?.trim()) current.set(k.trim(), v ?? '');
  }
  for (const part of setCookie.split(/,(?=\s*[A-Za-z0-9_-]+=)/)) {
    const [k, v] = part.split(';')[0].trim().split('=');
    if (k?.trim()) current.set(k.trim(), v ?? '');
  }
  return [...current.entries()].map(([k, v]) => `${k}=${v}`).join('; ');
}

/**
 * Post multipart form data, follow the 302 manually merging cookies.
 * Returns the followed GET's HTML + the cumulative cookie string.
 */
async function postAndFollow(
  fields: Record<string, string>,
  cookies: string,
): Promise<{ html: string; cookies: string }> {
  const formData = new FormData();
  for (const [k, v] of Object.entries(fields)) formData.append(k, v);

  const postRes = await fetch(BASE_URL, {
    method: 'POST',
    headers: { 'User-Agent': UA, Cookie: cookies, Referer: BASE_URL },
    body: formData,
    redirect: 'manual',
  }).catch(() => null);
  if (!postRes) return { html: '', cookies };

  let newCookies = mergeCookies(cookies, postRes.headers.get('set-cookie') ?? '');
  const location = postRes.headers.get('location') ?? BASE_URL;
  const redirectUrl = location.startsWith('http') ? location : `https://www.npt.gov.uk${location}`;

  const getRes = await fetch(redirectUrl, {
    headers: { 'User-Agent': UA, Cookie: newCookies },
    redirect: 'follow',
  }).catch(() => null);
  if (!getRes) return { html: '', cookies: newCookies };

  newCookies = mergeCookies(newCookies, getRes.headers.get('set-cookie') ?? '');
  return { html: await getRes.text().catch(() => ''), cookies: newCookies };
}

function parseAddressOptions(html: string): Array<{ value: string; text: string }> {
  const selectMatch = /<select[^>]+id="Address"[^>]*>([\s\S]*?)<\/select>/.exec(html);
  if (!selectMatch) return [];

  const out: Array<{ value: string; text: string }> = [];
  const re = /<option(?:[^>]+value="([^"]*)"[^>]*|[^>]*)>([^<]+)<\/option>/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(selectMatch[1])) !== null) {
    const value = m[1] ?? '';
    const text = stripHtml(m[2] ?? '');
    if (value) out.push({ value, text });
  }
  return out;
}

function parseSchedule(html: string): BinCollection[] {
  const startIdx = html.indexOf('Your next collection dates are:');
  if (startIdx < 0) return [];
  const content = html.slice(startIdx);

  const collections: BinCollection[] = [];
  const seen = new Set<string>();

  const h2Re = /<h2>([\s\S]*?)<\/h2>/g;
  const chunks: Array<{ date: string; chunk: string }> = [];
  let h2Match: RegExpExecArray | null;

  while ((h2Match = h2Re.exec(content)) !== null) {
    const isoDate = parseDateHeading(stripHtml(h2Match[1]));
    if (!isoDate) continue;
    const chunkStart = h2Match.index + h2Match[0].length;
    const nextH2 = /<h2>/g;
    nextH2.lastIndex = chunkStart;
    const nextH2Match = nextH2.exec(content);
    const chunkEnd = nextH2Match ? nextH2Match.index : content.length;
    chunks.push({ date: isoDate, chunk: content.slice(chunkStart, chunkEnd) });
  }

  const cardRe =
    /class="stretched-link govuk-link[^"]*"[^>]*>([\s\S]*?)<\/a>\s*<br\s*\/?>\s*<span[^>]*>([\s\S]*?)<\/span>/g;

  for (const { date, chunk } of chunks) {
    cardRe.lastIndex = 0;
    let cardMatch: RegExpExecArray | null;
    while ((cardMatch = cardRe.exec(chunk)) !== null) {
      const binName = stripHtml(cardMatch[1]);
      const container = stripHtml(cardMatch[2]);
      if (/batter/i.test(binName)) continue;

      const binType = inferBinType(binName);
      const colour = inferColour(container, binName);
      const key = `${date}:${binType}:${colour}`;
      if (seen.has(key)) continue;
      seen.add(key);

      collections.push({
        bin_type: binType,
        date,
        colour,
        frequency: 'weekly',
        notes: `${binName} — ${container}`,
      });
    }
  }
  return collections;
}

export const neathPortTalbotAdapter = sessionFlowAdapter<NPTSession>({
  gss_code: GSS_CODE,
  acquireSession: async (): Promise<NPTSession | null> => {
    const res = await fetch(BASE_URL, {
      headers: { 'User-Agent': UA },
      redirect: 'follow',
    }).catch(() => null);
    if (!res) return null;

    const html = await res.text().catch(() => '');
    const cookies = mergeCookies('', res.headers.get('set-cookie') ?? '');
    const token = extractHidden(html, '__RequestVerificationToken');
    const ufprt = extractHidden(html, 'ufprt');
    return token ? { cookies, token, ufprt } : null;
  },

  addressUrl: () => BASE_URL,
  // Address POST runs inside parseAddresses because we need the manual
  // post-and-follow with cookie merging — the factory's outer fetch would
  // drop cookies between the 302 hop. Provide an empty init so the outer
  // fetch is cheap and ignored.
  addressRequestInit: () => undefined,
  parseAddresses: async (_text, postcode, session): Promise<BinAddress[]> => {
    const normalised = postcode.trim().toUpperCase();
    const { html: page2 } = await postAndFollow(
      {
        __RequestVerificationToken: session.token,
        ufprt: session.ufprt,
        PostCode: normalised,
        action: 'Find address',
      },
      session.cookies,
    );
    return parseAddressOptions(page2).map(o => ({
      uprn: o.value,
      display: o.text,
      postcode: normalised,
    }));
  },

  collectionUrl: () => BASE_URL,
  collectionRequestInit: () => undefined,
  parseCollections: async (_text, address, session): Promise<BinCollection[]> => {
    const normalised = address.postcode.trim().toUpperCase();
    // Re-run the postcode POST to land on the address-selection page with
    // a fresh Addresses blob + token.
    const { html: page2, cookies: cookies2 } = await postAndFollow(
      {
        __RequestVerificationToken: session.token,
        ufprt: session.ufprt,
        PostCode: normalised,
        action: 'Find address',
      },
      session.cookies,
    );

    const addressesBlob = extractHidden(page2, 'Addresses');
    const token2 = extractHidden(page2, '__RequestVerificationToken');
    const ufprt2 = extractHidden(page2, 'ufprt');
    if (!token2 || !addressesBlob) return [];

    const { html: page3 } = await postAndFollow(
      {
        __RequestVerificationToken: token2,
        ufprt: ufprt2,
        Address: address.uprn,
        Addresses: addressesBlob,
        action: 'Find bin day',
      },
      cookies2,
    );
    return parseSchedule(page3);
  },

  dedupe: false,
});

export { GSS_CODE as NEATH_PORT_TALBOT_GSS_CODE };
