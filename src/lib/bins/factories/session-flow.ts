/**
 * Session-flow adapter factory.
 *
 * For councils that require a multi-step session-priming flow before the
 * actual address / collection lookup — typically Drupal/Firmstep/Idox/
 * ASP.NET ViewState shapes:
 *
 *   1. GET a form page (or auth endpoint) to extract tokens (form_build_id,
 *      auth-session sid, __VIEWSTATE, etc.) and capture session cookies.
 *   2. Use the captured state (plus cookies) when calling the address-lookup
 *      and collection-lookup endpoints.
 *
 * The factory itself is generic: the adapter supplies an `acquireSession`
 * function that returns whatever state-shape it needs. The state is passed
 * back to the URL / RequestInit builders.
 *
 * Session is re-acquired independently for lookupAddresses and getCollections
 * — most upstream sessions are short-lived (5-30 min) and the two calls may
 * happen with arbitrary gaps between them.
 */

import type { BinAdapter } from '../adapters/base';
import type { BinAddress, BinCollection } from '../types';
import { safeFetch, redactUrl, normalisePostcode, dedupeCollections, assertNotBlocked } from '../parsing';

export interface SessionFlowAdapterConfig<S> {
  gss_code: string;

  /**
   * Prepare the session. Called once per BinAdapter call (i.e. once per
   * lookupAddresses + once per getCollections). Returns null on failure,
   * which short-circuits the BinAdapter call to `[]`.
   *
   * Typical implementation: GET a form page, extract tokens from HTML, return
   * { cookies, csrf, sid, ... } as an opaque blob.
   */
  acquireSession: () => Promise<S | null>;

  /** Build the address-lookup URL using the acquired session. */
  addressUrl: (postcode: string, session: S) => string | URL;

  /** Optional request init for address lookup (method, body, headers). */
  addressRequestInit?: (postcode: string, session: S) => RequestInit | undefined;

  /**
   * Parse the response into addresses.
   * May return a Promise to allow nested fetches (e.g. token-refresh + retry).
   */
  parseAddresses: (body: string, postcode: string, session: S) =>
    BinAddress[] | Promise<BinAddress[]>;

  /** Build the collection-lookup URL using the acquired session. */
  collectionUrl: (address: BinAddress, session: S) => string | URL;

  /** Optional request init for collection lookup. */
  collectionRequestInit?: (address: BinAddress, session: S) => RequestInit | undefined;

  /**
   * Parse the response into collections.
   * May return a Promise to allow nested fetches (e.g. fetch a Bartec token
   * mid-flow and retry with the updated body).
   */
  parseCollections: (body: string, address: BinAddress, session: S) =>
    BinCollection[] | Promise<BinCollection[]>;

  /**
   * Optional fetch hook — wraps every request (NOT the acquireSession step,
   * which is owned by the adapter). Defaults to safeFetch with UA + 20s timeout.
   */
  fetcher?: (url: string, init?: RequestInit) => Promise<Response | null>;

  /** Extra headers merged into every fetched request. */
  baseHeaders?: HeadersInit;

  /** Auto-dedupe collections by (date, bin_type). Default true. */
  dedupe?: boolean;
}

export function sessionFlowAdapter<S>(config: SessionFlowAdapterConfig<S>): BinAdapter {
  const dedupe = config.dedupe ?? true;

  const fetcher =
    config.fetcher ??
    ((url: string, init?: RequestInit) =>
      safeFetch(url, {
        ...init,
        headers: { ...config.baseHeaders, ...(init?.headers ?? {}) },
        tag: `SessionFlowAdapter:${config.gss_code}`,
      }));

  // strict (address lookups): a refusal, challenge page or no answer throws,
  // so the user sees "lookup failed" rather than "no addresses".
  async function fetchBody(url: string | URL, init?: RequestInit, strict = false): Promise<string | null> {
    const res = await fetcher(url.toString(), init);
    const tag = `SessionFlowAdapter:${config.gss_code}`;
    if (strict) assertNotBlocked(res, null, tag);
    if (!res) return null;

    // `res.ok` is true only for 2xx. For 3xx redirects we treat the response
    // as "ok, body may be empty" and hand control back to the adapter's
    // parseAddresses/parseCollections. This is intentional and only kicks in
    // for callers that set `redirect: 'manual'` (or another non-default
    // redirect mode) in their request init — without that, fetch follows
    // redirects automatically and a 3xx status never surfaces here.
    //
    // Adapters that rely on this (Derby, Barnsley, Solihull, Neath Port
    // Talbot, etc.) typically re-issue the POST inside parseAddresses to
    // capture Set-Cookie + Location themselves, so the empty body returned
    // here is fine — what matters is that parseAddresses is *called* at all.
    const isRedirect = res.status >= 300 && res.status < 400;
    if (strict && !res.ok && !isRedirect) {
      assertNotBlocked(res, await res.clone().text().catch(() => ''), tag);
    }
    if (!res.ok && !isRedirect) {
      console.warn(
        `[SessionFlowAdapter:${config.gss_code}] HTTP ${res.status} for ${redactUrl(url)}`,
      );
      return null;
    }
    let text: string;
    try {
      text = await res.text();
    } catch {
      // Redirect responses commonly have empty bodies; surface as "" so the
      // adapter still gets a chance to parse / chain the next hop.
      return isRedirect ? '' : null;
    }
    if (strict) assertNotBlocked(res, text, tag);
    return text;
  }

  return {
    async lookupAddresses(postcode: string): Promise<BinAddress[]> {
      const normalised = normalisePostcode(postcode);
      const session = await config.acquireSession();
      if (!session) {
        // No session means the council's form never loaded for us.
        throw new Error(`SessionFlowAdapter:${config.gss_code}: could not open a session`);
      }

      const body = await fetchBody(
        config.addressUrl(normalised, session),
        config.addressRequestInit?.(normalised, session),
        true,
      );
      if (body === null) return [];

      try {
        return await config.parseAddresses(body, normalised, session);
      } catch (err) {
        console.error(
          `[SessionFlowAdapter:${config.gss_code}] parseAddresses threw:`,
          String(err),
        );
        return [];
      }
    },

    async getCollections(address: BinAddress): Promise<BinCollection[]> {
      const session = await config.acquireSession();
      if (!session) return [];

      const body = await fetchBody(
        config.collectionUrl(address, session),
        config.collectionRequestInit?.(address, session),
      );
      if (body === null) return [];

      try {
        const collections = await config.parseCollections(body, address, session);
        return dedupe ? dedupeCollections(collections) : collections;
      } catch (err) {
        console.error(
          `[SessionFlowAdapter:${config.gss_code}] parseCollections threw:`,
          String(err),
        );
        return [];
      }
    },
  };
}
