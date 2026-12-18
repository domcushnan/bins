/**
 * HTML scrape adapter factory.
 *
 * For councils whose bin-lookup widget renders HTML server-side and can be
 * scraped via plain fetch (no browser required). Covers form-post, query-string
 * GET, and two-stage flows (postcode → addresses HTML → UPRN → schedule HTML).
 *
 * Council adapters provide the URL builders + HTML→data parsers; the factory
 * handles HTTP, error handling, and post-processing (dedupe).
 */

import type { BinAdapter } from '../adapters/base';
import type { BinAddress, BinCollection } from '../types';
import { safeFetch, redactUrl, normalisePostcode, dedupeCollections, assertNotBlocked } from '../parsing';

export interface HtmlScrapeAdapterConfig {
  gss_code: string;

  /** Build the address-lookup URL from a (normalised) postcode. */
  addressUrl: (postcode: string) => string | URL;

  /** Optional request init for address lookup (method, body, headers, etc.). */
  addressRequestInit?: (postcode: string) => RequestInit | undefined;

  /**
   * Parse the HTML response into addresses.
   * May return a Promise to allow nested fetches (e.g. lookup a property
   * display string from a redirect URL).
   */
  parseAddresses: (html: string, postcode: string) => BinAddress[] | Promise<BinAddress[]>;

  /** Build the collection-lookup URL from a chosen address. */
  collectionUrl: (address: BinAddress) => string | URL;

  /** Optional request init for collection lookup. */
  collectionRequestInit?: (address: BinAddress) => RequestInit | undefined;

  /**
   * Parse the HTML response into collections.
   * May return a Promise to allow nested fetches (e.g. expand a per-bin
   * round list into individual collection-date pages).
   */
  parseCollections: (html: string, address: BinAddress) => BinCollection[] | Promise<BinCollection[]>;

  /**
   * Optional fetch hook — wraps every request. Use this for adapters needing
   * a proxy, cookie jar, or custom auth.
   *
   * If omitted, safeFetch with the default UA + 20s timeout is used.
   */
  fetcher?: (url: string, init?: RequestInit) => Promise<Response | null>;

  /** Extra headers merged into every request. */
  baseHeaders?: HeadersInit;

  /** If true, automatically dedupe collections by (date, bin_type). Default true. */
  dedupe?: boolean;

  /**
   * Optional retry-on-loading-spinner behaviour for the collection fetch.
   *
   * Some councils (SocietyWorks WasteWorks, Verint, etc.) return a placeholder
   * "Loading your bin days…" HTML response while the back-end fetches the data
   * client-side. The page only populates after a short delay. When configured,
   * the collection fetch is retried up to `attempts` times with `delayMs`
   * between retries, *while* the response matches `whileMatches`.
   *
   * Notes:
   *   - Only applies to getCollections (address lookup is presumed synchronous).
   *   - `whileMatches` is treated as a substring if a string, or a regex.
   *   - If the loading state never clears within the budget, returns null
   *     (caller sees empty collections).
   */
  collectionRetry?: {
    whileMatches: string | RegExp;
    attempts?: number;   // default 5
    delayMs?: number;    // default 2000
  };
}

export function htmlScrapeAdapter(config: HtmlScrapeAdapterConfig): BinAdapter {
  const dedupe = config.dedupe ?? true;

  const fetcher =
    config.fetcher ??
    ((url: string, init?: RequestInit) =>
      safeFetch(url, {
        ...init,
        headers: { ...config.baseHeaders, ...(init?.headers ?? {}) },
        tag: `HtmlScrapeAdapter:${config.gss_code}`,
      }));

  // strict (address lookups): a refusal, challenge page or no answer throws,
  // so the user sees "lookup failed" rather than "no addresses".
  async function fetchHtml(url: string | URL, init?: RequestInit, strict = false): Promise<string | null> {
    const res = await fetcher(url.toString(), init);
    if (strict) {
      assertNotBlocked(res, null, `HtmlScrapeAdapter:${config.gss_code}`);
      if (!res!.ok) {
        const body = await res!.text().catch(() => '');
        assertNotBlocked(res, body, `HtmlScrapeAdapter:${config.gss_code}`);
      }
    }
    if (!res || !res.ok) {
      if (res) {
        console.warn(
          `[HtmlScrapeAdapter:${config.gss_code}] HTTP ${res.status} for ${redactUrl(url)}`,
        );
      }
      return null;
    }
    let text: string;
    try {
      text = await res.text();
    } catch {
      return null;
    }
    if (strict) assertNotBlocked(res, text, `HtmlScrapeAdapter:${config.gss_code}`);
    return text;
  }

  return {
    async lookupAddresses(postcode: string): Promise<BinAddress[]> {
      const normalised = normalisePostcode(postcode);
      const html = await fetchHtml(
        config.addressUrl(normalised),
        config.addressRequestInit?.(normalised),
        true,
      );
      if (html === null) return [];
      try {
        return await config.parseAddresses(html, normalised);
      } catch (err) {
        console.error(`[HtmlScrapeAdapter:${config.gss_code}] parseAddresses threw:`, String(err));
        return [];
      }
    },

    async getCollections(address: BinAddress): Promise<BinCollection[]> {
      const url = config.collectionUrl(address);
      const init = config.collectionRequestInit?.(address);

      let html: string | null;
      if (config.collectionRetry) {
        const { whileMatches, attempts = 5, delayMs = 2000 } = config.collectionRetry;
        const matchesLoading = (s: string) =>
          typeof whileMatches === 'string'
            ? s.includes(whileMatches)
            : whileMatches.test(s);

        html = null;
        for (let attempt = 0; attempt < attempts; attempt++) {
          const body = await fetchHtml(url, init);
          if (body === null) break;
          if (!matchesLoading(body)) { html = body; break; }
          if (attempt < attempts - 1) await new Promise(r => setTimeout(r, delayMs));
        }
      } else {
        html = await fetchHtml(url, init);
      }

      if (html === null) return [];
      try {
        const collections = await config.parseCollections(html, address);
        return dedupe ? dedupeCollections(collections) : collections;
      } catch (err) {
        console.error(
          `[HtmlScrapeAdapter:${config.gss_code}] parseCollections threw:`,
          String(err),
        );
        return [];
      }
    },
  };
}
