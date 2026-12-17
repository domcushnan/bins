/**
 * Stockport Metropolitan Borough Council bin day adapter.
 * GSS: E08000007
 *
 * The forms.stockport.gov.uk form was rebuilt on a new SMBC "formbuilder"
 * stack that requires:
 *   - an antiforgery token (`__RequestVerificationToken`) extracted from the
 *     GET form page
 *   - the `.formbuilder.antiforgery.v2` + `.formbuilder.v2` cookies set on
 *     that same GET response
 *   - `multipart/form-data` encoding (NOT urlencoded) for the POST
 *   - the postcode field renamed to `yourAddress-postcode`
 *
 * The old urlencoded `postcode=…` POST returns HTTP 400 → 411 to /error.
 *
 * Live flow (4 hops, all on https://forms.stockport.gov.uk):
 *   1. GET  /bin-collections/address                  cookies + token
 *   2. POST /bin-collections/address (multipart)       302 → /address/automatic
 *           fields: __RequestVerificationToken, yourAddress-postcode, Path
 *   3. GET  /bin-collections/address/automatic         <option value="{UPRN}|{display}">
 *   4. POST /bin-collections/address/automatic (multipart) 302 → /bin-collections
 *           extra field: yourAddress-address={UPRN}|{display}
 *   5. GET  /bin-collections/bin-collections           contains link
 *           href="https://myaccount.stockport.gov.uk/bin-collections/show/{NEW_UPRN}/{display}"
 *           (server maps the forms-side UPRN to the myaccount-side one)
 *   6. GET  myaccount.stockport.gov.uk/bin-collections/show/{NEW_UPRN}/{display}
 *           HTML with <h3>Black/Green/Blue/Brown bin</h3> + following <p>date</p>
 *
 * sessionFlowAdapter handles steps 1-2. parseAddresses does step 3.
 * For collections we replay steps 2-6 inside parseCollections because the
 * factory only does one address-side POST and the server's session state
 * resets per cookie jar (we get a fresh session via acquireSession each call).
 */

import type { BinAddress, BinCollection } from '../types';
import { sessionFlowAdapter } from '../factories/session-flow';
import { BROWSER_UA, inferBinType, inferColour, parseUkDate, dedupeCollections } from '../parsing';

export const GSS_CODE = 'E08000007';

const BASE_URL          = 'https://forms.stockport.gov.uk';
const ADDRESS_URL       = `${BASE_URL}/bin-collections/address`;
const AUTOMATIC_URL     = `${BASE_URL}/bin-collections/address/automatic`;
const COLLECTIONS_URL   = `${BASE_URL}/bin-collections/bin-collections`;

const COMMON_HEADERS = {
  'User-Agent': BROWSER_UA,
  'Accept-Language': 'en-GB,en;q=0.9',
  'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
};

interface StockportSession { cookie: string; token: string }

// ── Token / cookie helpers ────────────────────────────────────────────────────

function extractToken(html: string): string {
  return html.match(/name="__RequestVerificationToken"[^>]+value="([^"]+)"/)?.[1] ?? '';
}

/**
 * Collapse a Set-Cookie header chain (which Node concatenates with commas) into
 * the `name=value; name=value` form fetch wants on a Cookie request header.
 */
function extractAllCookies(res: Response): string {
  return (res.headers.get('set-cookie') ?? '')
    .split(/,\s*(?=[A-Za-z_.][^=]+=)/)
    .flatMap(part => part.split(';'))
    .filter(p => p.includes('=') && !/^(path|domain|expires|max-age|secure|httponly|samesite)/i.test(p.trim()))
    .map(p => p.trim())
    .filter(Boolean)
    .join('; ');
}

/** Merge an additional Set-Cookie response into an existing cookie jar string. */
function mergeCookies(existing: string, res: Response): string {
  const fresh = extractAllCookies(res);
  if (!fresh) return existing;
  if (!existing) return fresh;

  const merged = new Map<string, string>();
  for (const c of existing.split('; ').filter(Boolean)) {
    const i = c.indexOf('=');
    if (i > 0) merged.set(c.slice(0, i), c.slice(i + 1));
  }
  for (const c of fresh.split('; ').filter(Boolean)) {
    const i = c.indexOf('=');
    if (i > 0) merged.set(c.slice(0, i), c.slice(i + 1));
  }
  return [...merged.entries()].map(([k, v]) => `${k}=${v}`).join('; ');
}

// ── Form builders ─────────────────────────────────────────────────────────────

function postcodeForm(token: string, postcode: string): FormData {
  const fd = new FormData();
  fd.append('__RequestVerificationToken', token);
  fd.append('yourAddress-postcode', postcode);
  fd.append('Path', 'address');
  return fd;
}

function addressForm(token: string, postcode: string, addressValue: string): FormData {
  const fd = new FormData();
  fd.append('__RequestVerificationToken', token);
  fd.append('yourAddress-postcode', postcode);
  fd.append('yourAddress-address', addressValue);
  fd.append('Path', 'address');
  return fd;
}

// ── Parsing ───────────────────────────────────────────────────────────────────

function parseAddressOptions(html: string, postcode: string): BinAddress[] {
  const out: BinAddress[] = [];
  // <option value="{UPRN}|{display}">{display}</option>
  const optRe = /<option[^>]+value="(\d{6,})\|([^"]+)"[^>]*>([^<]+)<\/option>/gi;
  let m: RegExpExecArray | null;
  while ((m = optRe.exec(html)) !== null) {
    const uprn = m[1];
    const display = (m[3] || m[2]).replace(/\s+/g, ' ').trim();
    if (uprn && display) out.push({ uprn, display, postcode });
  }
  return out;
}

function extractMyaccountUrl(html: string): string | null {
  const m = html.match(/https:\/\/myaccount\.stockport\.gov\.uk\/bin-collections\/show\/[^'"<>]+/);
  return m ? m[0] : null;
}

function parseCollectionHtml(html: string): BinCollection[] {
  const out: BinCollection[] = [];

  // Each bin is rendered as:
  //   <h3>{Colour} bin</h3>
  //   <p class="sub-title">{contents}</p>
  //   <p>\n{Weekday, D Month YYYY}</p>
  const blockRe = /<h3[^>]*>([^<]+)<\/h3>([\s\S]*?)(?=<h3[^>]*>|<\/div\s*>\s*<\/div>|$)/gi;
  let m: RegExpExecArray | null;
  while ((m = blockRe.exec(html)) !== null) {
    const heading = m[1].trim();                                  // "Black bin"
    const body = m[2];
    const subM = body.match(/<p[^>]*class="[^"]*sub-title[^"]*"[^>]*>([^<]+)<\/p>/i);
    const sub = subM ? subM[1].trim() : '';                       // "Garden and food waste"

    // The date paragraph is the first <p> after sub-title that contains a date.
    const dateMatches = [...body.matchAll(/<p[^>]*>([\s\S]*?)<\/p>/gi)];
    for (const dm of dateMatches) {
      const raw = dm[1].replace(/<[^>]+>/g, '').trim();
      const iso = parseUkDate(raw);
      if (!iso) continue;

      const combined = `${heading} ${sub}`;
      out.push({
        bin_type: inferBinType(combined),
        date: iso,
        colour: inferColour(heading),
        frequency: 'fortnightly',
        notes: sub ? `${heading} — ${sub}` : heading,
      });
      break; // one date per bin block
    }
  }

  return dedupeCollections(out);
}

// ── Session bootstrap ─────────────────────────────────────────────────────────

async function acquireSession(): Promise<StockportSession | null> {
  const res = await fetch(ADDRESS_URL, { headers: COMMON_HEADERS }).catch(() => null);
  if (!res || !res.ok) return null;

  const html = await res.text().catch(() => '');
  const token = extractToken(html);
  const cookie = extractAllCookies(res);
  if (!token || !cookie) return null;

  return { cookie, token };
}

// ── Adapter ───────────────────────────────────────────────────────────────────

export const stockportAdapter = sessionFlowAdapter<StockportSession>({
  gss_code: GSS_CODE,
  acquireSession,

  addressUrl: () => ADDRESS_URL,
  addressRequestInit: (postcode, session) => ({
    method: 'POST',
    redirect: 'manual',
    headers: {
      ...COMMON_HEADERS,
      'Cookie': session.cookie,
      'Referer': ADDRESS_URL,
      'Origin': BASE_URL,
    },
    body: postcodeForm(session.token, postcode),
  }),
  parseAddresses: async (_body, postcode, session): Promise<BinAddress[]> => {
    // The POST returned 302; cookies are still valid. GET /address/automatic
    // to read the populated <option> list.
    const res = await fetch(AUTOMATIC_URL, {
      headers: {
        ...COMMON_HEADERS,
        'Cookie': session.cookie,
        'Referer': ADDRESS_URL,
      },
    }).catch(() => null);
    if (!res || !res.ok) return [];
    const html = await res.text().catch(() => '');
    return parseAddressOptions(html, postcode);
  },

  // Collections: factory does the postcode POST; parseCollections replays the
  // rest of the flow (address-select POST + collections page GET + myaccount GET).
  collectionUrl: () => ADDRESS_URL,
  collectionRequestInit: (address, session) => ({
    method: 'POST',
    redirect: 'manual',
    headers: {
      ...COMMON_HEADERS,
      'Cookie': session.cookie,
      'Referer': ADDRESS_URL,
      'Origin': BASE_URL,
    },
    body: postcodeForm(session.token, address.postcode),
  }),
  parseCollections: async (_body, address, session): Promise<BinCollection[]> => {
    // 1. GET /address/automatic to pick up a fresh token for the address POST.
    const autoRes = await fetch(AUTOMATIC_URL, {
      headers: {
        ...COMMON_HEADERS,
        'Cookie': session.cookie,
        'Referer': ADDRESS_URL,
      },
    }).catch(() => null);
    if (!autoRes || !autoRes.ok) return [];

    const autoHtml = await autoRes.text().catch(() => '');
    const autoToken = extractToken(autoHtml) || session.token;
    let cookie = mergeCookies(session.cookie, autoRes);

    // 2. POST address selection. Server expects "{UPRN}|{display}" — same shape
    //    as the <option value>. Display must be the exact text the server gave
    //    us (upper-cased postcode etc), which we preserved when storing the
    //    address from parseAddressOptions.
    const addressValue = `${address.uprn}|${address.display}`;
    const selRes = await fetch(AUTOMATIC_URL, {
      method: 'POST',
      redirect: 'manual',
      headers: {
        ...COMMON_HEADERS,
        'Cookie': cookie,
        'Referer': AUTOMATIC_URL,
        'Origin': BASE_URL,
      },
      body: addressForm(autoToken, address.postcode, addressValue),
    }).catch(() => null);
    if (!selRes) return [];
    cookie = mergeCookies(cookie, selRes);

    // 3. GET /bin-collections — the "confirm your address" page that links to
    //    the actual myaccount.stockport.gov.uk collections page.
    const confirmRes = await fetch(COLLECTIONS_URL, {
      headers: {
        ...COMMON_HEADERS,
        'Cookie': cookie,
        'Referer': AUTOMATIC_URL,
      },
    }).catch(() => null);
    if (!confirmRes || !confirmRes.ok) return [];

    const confirmHtml = await confirmRes.text().catch(() => '');
    const myaccountUrl = extractMyaccountUrl(confirmHtml);
    if (!myaccountUrl) return [];

    // 4. GET the myaccount collections page. URL contains literal spaces and
    //    commas in the path; encode just the spaces (commas are valid).
    const encodedUrl = myaccountUrl.replace(/ /g, '%20');
    const collRes = await fetch(encodedUrl, {
      headers: {
        ...COMMON_HEADERS,
        'Referer': COLLECTIONS_URL,
      },
    }).catch(() => null);
    if (!collRes || !collRes.ok) return [];

    return parseCollectionHtml(await collRes.text().catch(() => ''));
  },

  dedupe: false,
});

export { GSS_CODE as STOCKPORT_GSS_CODE };
