/**
 * Sefton Metropolitan Borough Council bin day adapter.
 * GSS: E08000014
 *
 * Umbraco MVC form on sefton.gov.uk. The form changed in 2026 to
 * `enctype="multipart/form-data"` (was urlencoded) — POSTs that send a
 * urlencoded body now return 400, which is what broke the previous
 * adapter.
 *
 * The flow is a 3-step POST-Redirect-GET against the SAME endpoint:
 *   /bins-and-recycling/bins-and-recycling/when-is-my-bin-collection-day/
 *
 *   1. GET    → tokens (__RequestVerificationToken + ufprt) + antiforgery
 *               cookie
 *   2. POST   {Postcode, tokens}                     → 302 + UMB_SESSION
 *      GET    (follow redirect, carrying cookies)    → HTML with
 *                                                       <select name="selectedValue">
 *   3. POST   {selectedValue, fresh tokens}          → 302
 *      GET    (follow redirect, carrying cookies)    → schedule tables
 *
 * The 302 sets a server-side session that the redirected GET reads to render
 * the next page. Skipping the redirect (or losing cookies across it) returns
 * the empty form, which is what every previous "I sent the multipart body
 * correctly" attempt landed on.
 *
 * The option `value=` for an address is a tilde-delimited tuple like
 *   "FLAT 1~~~~3~~EXAMPLE ROAD~TOWN~ZZ1 1ZZ"
 * which is what the server expects back as `selectedValue` — we pass it
 * through verbatim as `BinAddress.uprn`.
 *
 * The schedule HTML uses one <table> per bin type with rows of:
 *   <td>{img} {Bin name}</td><td>{Day-of-week}</td><td>{DD/MM/YYYY}</td><td>...</td>
 */

import type { BinAdapter } from './base';
import type { BinAddress, BinCollection } from '../types';
import {
  BROWSER_UA,
  dedupeCollections,
  inferBinType,
  inferColour,
  normalisePostcode,
  parseUkDate,
  safeFetch,
} from '../parsing';

export const SEFTON_GSS_CODE = 'E08000014';

const BASE_URL = 'https://www.sefton.gov.uk';
const FORM_URL =
  `${BASE_URL}/bins-and-recycling/bins-and-recycling/when-is-my-bin-collection-day/`;

const COMMON_HEADERS: Record<string, string> = {
  'User-Agent': BROWSER_UA,
  'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
  'Accept-Language': 'en-GB,en;q=0.9',
};

// ── Cookie / token helpers ────────────────────────────────────────────────────

/**
 * Parse `Set-Cookie` headers returned by Node fetch (which joins multiple
 * Set-Cookie headers with ", "). Split on `, name=` boundary, then strip
 * attributes (`Path`, `Expires`, `HttpOnly`, …) and keep `name=value` pairs.
 */
function extractAllCookies(res: Response): string {
  return (res.headers.get('set-cookie') ?? '')
    .split(/,\s*(?=[A-Za-z_][A-Za-z0-9_.-]*=)/)
    .flatMap(part => part.split(';'))
    .filter(p =>
      p.includes('=') &&
      !/^(path|domain|expires|max-age|secure|httponly|samesite)/i.test(p.trim()))
    .map(p => p.trim())
    .filter(Boolean)
    .join('; ');
}

/** Merge a cookie string into an existing jar; later values win. */
function mergeCookies(existing: string, incoming: string): string {
  if (!incoming) return existing;
  if (!existing) return incoming;
  const jar = new Map<string, string>();
  for (const raw of (existing + '; ' + incoming).split(/;\s*/)) {
    const eq = raw.indexOf('=');
    if (eq > 0) jar.set(raw.slice(0, eq).trim(), raw.slice(eq + 1).trim());
  }
  return [...jar.entries()].map(([k, v]) => `${k}=${v}`).join('; ');
}

function extractTokens(html: string): { rvt: string; ufprt: string } | null {
  // The page renders several <form> tags (nav search, share buttons, etc.).
  // Scope to the bin-day form whose `action="…when-is-my-bin…"`.
  const formMatch = html.match(
    /<form[^>]*action="[^"]*when-is-my-bin[^"]*"[\s\S]*?<\/form>/i,
  );
  const scope = formMatch?.[0] ?? html;
  const rvt =
    scope.match(/name="__RequestVerificationToken"[^>]*value="([^"]+)"/)?.[1];
  const ufprt = scope.match(/name="ufprt"[^>]*value="([^"]+)"/)?.[1];
  if (!rvt || !ufprt) return null;
  return { rvt, ufprt };
}

// ── Multipart form builders ───────────────────────────────────────────────────

function postcodeForm(rvt: string, ufprt: string, postcode: string): FormData {
  const fd = new FormData();
  fd.append('__RequestVerificationToken', rvt);
  fd.append('ufprt', ufprt);
  fd.append('Postcode', postcode);
  // Server-side Streetname validation is bypassed when Postcode is present —
  // we send an empty string to satisfy the form schema.
  fd.append('Streetname', '');
  return fd;
}

function selectAddressForm(rvt: string, ufprt: string, value: string): FormData {
  const fd = new FormData();
  fd.append('__RequestVerificationToken', rvt);
  fd.append('ufprt', ufprt);
  fd.append('selectedValue', value);
  return fd;
}

// ── Parsing ───────────────────────────────────────────────────────────────────

function parseAddressOptions(html: string, postcode: string): BinAddress[] {
  const selectMatch = html.match(
    /<select[^>]+name="selectedValue"[^>]*>([\s\S]*?)<\/select>/i,
  );
  if (!selectMatch) return [];

  const out: BinAddress[] = [];
  const optRe = /<option[^>]+value="([^"]+)"[^>]*>([\s\S]*?)<\/option>/gi;
  let m: RegExpExecArray | null;
  while ((m = optRe.exec(selectMatch[1])) !== null) {
    const optionValue = m[1];
    const display = m[2]
      .replace(/<[^>]+>/g, '')
      .replace(/&nbsp;/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
    if (!optionValue || !display) continue;
    if (/please select|select an address/i.test(display)) continue;
    // The option value IS the server's address key; pass it through.
    out.push({ uprn: optionValue, display, postcode });
  }
  return out;
}

function parseScheduleHtml(html: string): BinCollection[] {
  const out: BinCollection[] = [];

  const rowRe = /<tr[^>]*>([\s\S]*?)<\/tr>/gi;
  let rm: RegExpExecArray | null;
  while ((rm = rowRe.exec(html)) !== null) {
    if (/<th\b/i.test(rm[1])) continue;
    const cells = (rm[1].match(/<td[^>]*>([\s\S]*?)<\/td>/gi) ?? [])
      .map(td =>
        td
          .replace(/<[^>]+>/g, '')
          .replace(/&nbsp;/g, ' ')
          .replace(/\s+/g, ' ')
          .trim(),
      );
    if (cells.length < 2) continue;

    const rawType = cells[0];
    if (!rawType) continue;

    // Date is usually cell[2]; defensively scan from rightmost cell back.
    let iso: string | null = null;
    for (let i = cells.length - 1; i >= 1; i--) {
      iso = parseUkDate(cells[i]);
      if (iso) break;
    }
    if (!iso) continue;

    out.push({
      bin_type: inferBinType(rawType),
      date: iso,
      colour: inferColour(rawType),
      frequency: 'fortnightly',
      notes: rawType,
    });
  }

  return dedupeCollections(out);
}

// ── HTTP step helpers ─────────────────────────────────────────────────────────

/** GET the form page, return the initial cookie + tokens. */
async function startSession(): Promise<
  { cookie: string; rvt: string; ufprt: string } | null
> {
  const res = await safeFetch(FORM_URL, {
    headers: COMMON_HEADERS,
    tag: `Sefton:${SEFTON_GSS_CODE}:start`,
  });
  if (!res || !res.ok) return null;
  const html = await res.text().catch(() => '');
  const tokens = extractTokens(html);
  if (!tokens) return null;
  return { cookie: extractAllCookies(res), ...tokens };
}

/**
 * POST the form with the supplied tokens + body, then follow the 302 to read
 * the resulting page. Returns the rendered HTML and the final cookie jar so
 * subsequent steps can keep the session.
 */
async function postAndFollow(
  cookie: string,
  body: FormData,
): Promise<{ html: string; cookie: string } | null> {
  const postRes = await safeFetch(FORM_URL, {
    method: 'POST',
    headers: { ...COMMON_HEADERS, Cookie: cookie },
    body,
    redirect: 'manual',
    tag: `Sefton:${SEFTON_GSS_CODE}:post`,
  } as RequestInit & { redirect?: 'manual' });
  if (!postRes) return null;

  // Sefton always 302s back to the same path. If it returns 200 directly it
  // means antiforgery failed (token mismatch or missing cookie) — bail.
  if (postRes.status !== 302) {
    console.warn(
      `[Sefton:${SEFTON_GSS_CODE}] expected 302, got ${postRes.status}`,
    );
    return null;
  }

  const merged = mergeCookies(cookie, extractAllCookies(postRes));
  const loc = postRes.headers.get('location') ?? FORM_URL;
  const target = loc.startsWith('http') ? loc : `${BASE_URL}${loc}`;

  const getRes = await safeFetch(target, {
    headers: { ...COMMON_HEADERS, Cookie: merged },
    tag: `Sefton:${SEFTON_GSS_CODE}:follow`,
  });
  if (!getRes || !getRes.ok) return null;

  const finalCookie = mergeCookies(merged, extractAllCookies(getRes));
  const html = await getRes.text().catch(() => '');
  return { html, cookie: finalCookie };
}

// ── Adapter ───────────────────────────────────────────────────────────────────
//
// This adapter wires the 3-step flow by hand because each session is tied to
// (cookies × antiforgery × server-side state) and `sessionFlowAdapter` can't
// thread the post-step cookies into the follow-up GET-with-Cookies request.

export const seftonAdapter: BinAdapter = {
  async lookupAddresses(postcode: string): Promise<BinAddress[]> {
    const normalised = normalisePostcode(postcode);
    const session = await startSession();
    if (!session) return [];

    const postcodeResult = await postAndFollow(
      session.cookie,
      postcodeForm(session.rvt, session.ufprt, normalised),
    );
    if (!postcodeResult) return [];

    return parseAddressOptions(postcodeResult.html, normalised);
  },

  async getCollections(address: BinAddress): Promise<BinCollection[]> {
    // Re-acquire the session — adapters are stateless and the address-lookup
    // session may have expired by the time the collection lookup runs.
    const session = await startSession();
    if (!session) return [];

    const postcodeResult = await postAndFollow(
      session.cookie,
      postcodeForm(session.rvt, session.ufprt, address.postcode),
    );
    if (!postcodeResult) return [];

    // The follow-up page re-renders the form with fresh tokens. We need
    // those to authenticate the selectedValue POST.
    const refreshed = extractTokens(postcodeResult.html);
    if (!refreshed) return [];

    const isSelectedValue = address.uprn.includes('~~');
    if (!isSelectedValue) {
      // Single-address postcode placeholder — the postcode page itself
      // already contains the schedule.
      return parseScheduleHtml(postcodeResult.html);
    }

    const selectResult = await postAndFollow(
      postcodeResult.cookie,
      selectAddressForm(refreshed.rvt, refreshed.ufprt, address.uprn),
    );
    if (!selectResult) return [];

    return parseScheduleHtml(selectResult.html);
  },
};
