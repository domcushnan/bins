/**
 * Pembrokeshire County Council (Sir Benfro) bin day adapter.
 * GSS: W06000009
 *
 * Two endpoints on nearest.pembrokeshire.gov.uk:
 *   1. GET /searchaddresses?query={postcode} — JSON suggestions list
 *      Returns { suggestions: [{ value: "address", data: "UPRN" }] }
 *   2. GET /property/{uprn} — HTML page with bin collection divs
 *
 * Pembrokeshire kerbside-sorts: all streams collect on the same day,
 * food/recycling weekly, residual fortnightly.
 *
 * The upstream sits behind an F5 BIG-IP WAF that blocks Vercel egress IPs at
 * the TCP layer. Routed through a Supabase edge-function proxy
 * (pembrokeshire-proxy on Deno Deploy); falls back to direct fetch for local
 * dev / non-cloud IPs.
 */

import { htmlScrapeAdapter } from '../factories/html-scrape';
import { jsonApiAdapter } from '../factories/json-api';
import {
BROWSER_UA,
dedupeCollections,
inferBinType,
inferColour,
parseUkDate,
} from '../parsing';
import type { BinCollection } from '../types';
import type { BinAdapter } from './base';
import { proxyEndpoint } from '../proxy';

const GSS_CODE = 'W06000009';
const BASE_URL = 'https://nearest.pembrokeshire.gov.uk';

const PROXY = proxyEndpoint('pembrokeshire-proxy');

/** Proxy-aware fetcher used by both factories. */
async function proxyFetch(path: string): Promise<Response | null> {
  if (PROXY) {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 20_000);
    try {
      const res = await fetch(PROXY.url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${PROXY.key}` },
        body: JSON.stringify({ path }),
        signal: ctrl.signal,
      });
      clearTimeout(timer);
      if (res.ok) return res;
      console.warn(`[PembrokeshireAdapter] proxy ${res.status}, falling back to direct`);
    } catch (err) {
      clearTimeout(timer);
      console.warn('[PembrokeshireAdapter] proxy error, falling back:', String(err));
    }
  }
  try {
    return await fetch(`${BASE_URL}${path}`, {
      headers: {
        'User-Agent': BROWSER_UA,
        'Accept-Language': 'en-GB,en;q=0.9',
        Referer: `${BASE_URL}/`,
      },
    });
  } catch (err) {
    console.error('[PembrokeshireAdapter] direct fetch error:', String(err));
    return null;
  }
}

// Path from full URL — strip BASE_URL prefix the factories pass through.
const toPath = (url: string): string =>
  url.startsWith(BASE_URL) ? url.slice(BASE_URL.length) : url;

// ── Address lookup (JSON) ─────────────────────────────────────────────────────

interface SearchSuggestion { value: string; data: string }
interface SearchResponse { suggestions?: SearchSuggestion[] }

const addressLookup = jsonApiAdapter({
  gss_code: GSS_CODE,
  addressUrl: (postcode) => `${BASE_URL}/searchaddresses?query=${encodeURIComponent(postcode)}`,
  collectionUrl: () => '', // unused, replaced by HTML factory
  parseCollections: () => [],
  fetcher: (url) => proxyFetch(toPath(url)),
  parseAddresses: (json, postcode) => {
    const data = json as SearchResponse;
    if (!Array.isArray(data.suggestions)) return [];
    return data.suggestions.map(s => ({
      uprn: s.data,
      display: s.value,
      postcode,
    }));
  },
});

// ── Collection lookup (HTML) ─────────────────────────────────────────────────

const CDN_IMAGE = 'cdn.pembrokeshire.gov.uk/images';

function parsePropertyHtml(html: string): BinCollection[] {
  const collections: BinCollection[] = [];
  const divRe =
    /<div\s[^>]*class="[^"]*col-6 col-md-4 text-center mb-3[^"]*"[^>]*>([\s\S]*?)<\/div>/gi;
  let m: RegExpExecArray | null;
  while ((m = divRe.exec(html)) !== null) {
    const inner = m[1];
    if (!inner.includes(CDN_IMAGE)) continue;

    const titleMatch = inner.match(/title="([^"]+)"/i);
    const title = titleMatch ? titleMatch[1].trim() : '';

    const strongMatch = inner.match(/<strong[^>]*>(\d{1,2}\/\d{1,2}\/\d{4})<\/strong>/i);
    if (!strongMatch) continue;
    const iso = parseUkDate(strongMatch[1]);
    if (!iso) continue;

    const bin_type = inferBinType(title);
    const colour = title ? inferColour(title) : 'unknown';
    const frequency: BinCollection['frequency'] =
      bin_type === 'general' ? 'fortnightly' : 'weekly';

    collections.push({
      bin_type,
      date: iso,
      colour,
      frequency,
      notes: title || undefined,
    });
  }
  return dedupeCollections(collections);
}

const collectionLookup = htmlScrapeAdapter({
  gss_code: GSS_CODE,
  addressUrl: () => '', // unused; we only use this for getCollections
  parseAddresses: () => [],
  collectionUrl: (address) => `${BASE_URL}/property/${encodeURIComponent(address.uprn)}`,
  parseCollections: (html) => parsePropertyHtml(html),
  fetcher: (url) => proxyFetch(toPath(url)),
  dedupe: false, // we dedupe inside the parser already
});

// ── Combined adapter ─────────────────────────────────────────────────────────

export const pembrokeshireAdapter: BinAdapter = {
  lookupAddresses: addressLookup.lookupAddresses,
  getCollections: collectionLookup.getCollections,
};

export { GSS_CODE as PEMBROKESHIRE_GSS_CODE };
