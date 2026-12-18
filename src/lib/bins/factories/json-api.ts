/**
 * JSON API adapter factory.
 *
 * For councils where both address lookup and collection lookup return JSON
 * (Bartec, Whitespace, custom JSONP/JSON-RPC, etc.). The factory handles the
 * HTTP plumbing — timeout, UA, error→[] — and delegates parsing to council
 * callbacks.
 */

import type { BinAdapter } from '../adapters/base';
import type { BinAddress, BinCollection } from '../types';
import { safeFetch, normalisePostcode, LookupBlockedError, assertNotBlocked } from '../parsing';

export interface JsonApiAdapterConfig {
  gss_code: string;

  /** Build the address-lookup URL from a (normalised) postcode. */
  addressUrl: (postcode: string) => string;

  /**
   * Parse the JSON response into addresses.
   * May return a Promise to allow nested fetches.
   */
  parseAddresses: (json: unknown, postcode: string) =>
    BinAddress[] | Promise<BinAddress[]>;

  /** Build the collection-lookup URL from an address. */
  collectionUrl: (address: BinAddress) => string;

  /**
   * Parse the JSON response into collections.
   * May return a Promise to allow nested fetches (Alloy waste API N+1,
   * Bartec token refresh, etc.).
   */
  parseCollections: (json: unknown, address: BinAddress) =>
    BinCollection[] | Promise<BinCollection[]>;

  /**
   * Optional fetch hook — wraps every request. Use this for adapters that
   * need a proxy (e.g. Pembrokeshire's WAF-blocked endpoint), custom
   * headers, cookies, or JSONP unwrapping.
   *
   * If omitted, safeFetch with the default UA + 20s timeout is used.
   * The fetcher receives the per-call RequestInit (if any) so it can apply
   * method, body, headers etc.
   */
  fetcher?: (url: string, init?: RequestInit) => Promise<Response | null>;

  /**
   * Optional request init applied to the default fetcher.
   * Acts as a fallback shared across address + collection calls; per-call
   * inits below take precedence.
   */
  requestInit?: RequestInit;

  /** Optional per-call request init for the address lookup. */
  addressRequestInit?: (postcode: string) => RequestInit | undefined;

  /** Optional per-call request init for the collection lookup. */
  collectionRequestInit?: (address: BinAddress) => RequestInit | undefined;

  /** Optional pre-parse: transform raw text → JSON-parseable string. */
  unwrapResponse?: (text: string) => string;
}

export function jsonApiAdapter(config: JsonApiAdapterConfig): BinAdapter {
  const fetcher =
    config.fetcher ??
    ((url: string, init?: RequestInit) => {
      // Merge: default config.requestInit ← per-call init (per-call wins on collisions).
      const baseHeaders = (config.requestInit?.headers ?? {}) as HeadersInit;
      const callHeaders = (init?.headers ?? {}) as HeadersInit;
      return safeFetch(url, {
        ...config.requestInit,
        ...init,
        headers: { ...(baseHeaders as Record<string, string>), ...(callHeaders as Record<string, string>) },
        tag: `JsonApiAdapter:${config.gss_code}`,
      });
    });

  // strict (address lookups): a refusal, challenge page or no answer throws,
  // so the user sees "lookup failed" rather than "no addresses".
  async function fetchJson(url: string, init?: RequestInit, strict = false): Promise<unknown | null> {
    const res = await fetcher(url, init);
    const tag = `JsonApiAdapter:${config.gss_code}`;
    if (strict) {
      assertNotBlocked(res, null, tag);
      if (!res!.ok) assertNotBlocked(res, await res!.text().catch(() => ''), tag);
    }
    if (!res || !res.ok) return null;
    let text: string;
    try {
      text = await res.text();
    } catch {
      return null;
    }
    if (strict) assertNotBlocked(res, text, tag);
    try {
      const unwrapped = config.unwrapResponse ? config.unwrapResponse(text) : text;
      return JSON.parse(unwrapped) as unknown;
    } catch {
      return null;
    }
  }

  return {
    async lookupAddresses(postcode: string): Promise<BinAddress[]> {
      const normalised = normalisePostcode(postcode);
      const url = config.addressUrl(normalised);
      const json = await fetchJson(url, config.addressRequestInit?.(normalised), true);
      if (json === null) return [];
      try {
        return await config.parseAddresses(json, normalised);
      } catch (err) {
        if (err instanceof LookupBlockedError) throw err;
        console.error(`[JsonApiAdapter:${config.gss_code}] parseAddresses threw:`, String(err));
        return [];
      }
    },

    async getCollections(address: BinAddress): Promise<BinCollection[]> {
      const url = config.collectionUrl(address);
      const json = await fetchJson(url, config.collectionRequestInit?.(address));
      if (json === null) return [];
      try {
        return await config.parseCollections(json, address);
      } catch (err) {
        console.error(`[JsonApiAdapter:${config.gss_code}] parseCollections threw:`, String(err));
        return [];
      }
    },
  };
}
