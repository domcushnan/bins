/**
 * Shared client for councils whose bin-day page is a "RenderForm" self-service
 * form (an ASP.NET MVC form builder served at /renderform?t=<id>&k=<key>).
 *
 *   lookupAddresses
 *     POST /core/addresslookup  query=<postcode>&searchNlpg=<flag>&classification=
 *       → JSON, either [{ Key: "U<uprn>", Value: "<address>" }] or
 *         { "U<uprn>": "<address>" } depending on the form's NLPG setting.
 *
 *   fetchResultPage
 *     1. GET  /renderform?t=..&k=..  → antiforgery cookie, form GUID and the
 *        hidden fields of form#edit-item
 *     2. POST /renderform/Form  (those fields + <address field>=U<uprn>,
 *        Trigger=submit) → the HTML of the next page, which each council
 *        adapter parses itself.
 */

import type { BinAddress } from '../types';
import { assertNotBlocked, normalisePostcode, redactUrl, safeFetch } from '../parsing';
import { decodeHtmlText } from './_localgov-strict';

export interface RenderFormConfig {
  /** Council name for error messages. */
  name: string;
  /** Origin of the self-service host, no trailing slash. */
  base: string;
  /** Path and query of the form, e.g. "/renderform?t=1&k=ABC". */
  formPath: string;
  /** Name of the form's address-lookup field, e.g. "FF1234". */
  addressField: string;
  /** Value the form sends as searchNlpg. */
  searchNlpg: boolean;
  /** Log tag. */
  tag: string;
}

/** "ab12cd" → "AB1 2CD": the address search expects the spaced form. */
export function spacedPostcode(raw: string): string {
  const pc = normalisePostcode(raw).replace(/\s+/g, '');
  return pc.length > 3 ? `${pc.slice(0, -3)} ${pc.slice(-3)}` : pc;
}

export function parseRenderFormAddresses(body: unknown, postcode: string, name: string): BinAddress[] {
  let pairs: Array<[unknown, unknown]>;
  if (Array.isArray(body)) {
    pairs = body.map((r) => [r?.Key, r?.Value] as [unknown, unknown]);
  } else if (body && typeof body === 'object') {
    pairs = Object.entries(body as Record<string, unknown>);
  } else {
    throw new Error(`${name}: unexpected address lookup response`);
  }
  const out: BinAddress[] = [];
  const seen = new Set<string>();
  for (const [key, label] of pairs) {
    const m = typeof key === 'string' ? /^U(\d+)$/.exec(key) : null;
    if (!m || typeof label !== 'string' || !label.trim() || seen.has(m[1])) continue;
    seen.add(m[1]);
    out.push({ uprn: m[1], display: decodeHtmlText(label), postcode });
  }
  return out;
}

/** Hidden and text inputs of form#edit-item, by name. */
export function readRenderForm(html: string, name: string): Record<string, string> {
  const start = html.search(/<form\b[^>]*\bid="edit-item"/i);
  if (start < 0) throw new Error(`${name}: bin day form missing`);
  const end = html.indexOf('</form>', start);
  const form = html.slice(start, end < 0 ? undefined : end);
  const fields: Record<string, string> = {};
  for (const m of form.matchAll(/<input\b[^>]*>/gi)) {
    const field = /\bname="([^"]*)"/i.exec(m[0])?.[1];
    if (!field) continue;
    fields[field] = decodeHtmlText(/\bvalue="([^"]*)"/i.exec(m[0])?.[1] ?? '');
  }
  if (!fields.__RequestVerificationToken || !fields.FormGuid) {
    throw new Error(`${name}: bin day form is missing its tokens`);
  }
  return fields;
}

/** Minimal cookie jar: the form POST needs the antiforgery and session cookies. */
class Jar {
  private cookies = new Map<string, string>();

  take(res: Response) {
    const list = typeof res.headers.getSetCookie === 'function' ? res.headers.getSetCookie() : [];
    for (const c of list) {
      const [pair] = c.split(';');
      const eq = pair.indexOf('=');
      if (eq > 0) this.cookies.set(pair.slice(0, eq).trim(), pair.slice(eq + 1).trim());
    }
  }

  header(): Record<string, string> {
    return this.cookies.size ? { Cookie: [...this.cookies].map(([k, v]) => `${k}=${v}`).join('; ') } : {};
  }
}

export function renderFormClient(config: RenderFormConfig) {
  const formUrl = `${config.base}${config.formPath}`;
  const lookupUrl = `${config.base}/core/addresslookup`;
  const submitUrl = `${config.base}/renderform/Form`;

  async function post(url: string, form: Record<string, string>, jar?: Jar) {
    const res = await safeFetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
        'X-Requested-With': 'XMLHttpRequest',
        Referer: formUrl,
        ...(jar?.header() ?? {}),
      },
      body: new URLSearchParams(form).toString(),
      tag: config.tag,
    });
    if (res && jar) jar.take(res);
    return { res, body: res ? await res.text() : null };
  }

  return {
    async lookupAddresses(rawPostcode: string): Promise<BinAddress[]> {
      const postcode = spacedPostcode(rawPostcode);
      const { res, body } = await post(lookupUrl, {
        query: postcode,
        searchNlpg: config.searchNlpg ? 'True' : 'False',
        classification: '',
      });
      assertNotBlocked(res, body, config.name);
      if (!res!.ok) {
        throw new Error(`${config.name} address lookup HTTP ${res!.status} (${redactUrl(lookupUrl)})`);
      }
      let parsed: unknown;
      try {
        parsed = JSON.parse(body ?? '');
      } catch {
        throw new Error(`${config.name}: address lookup did not return JSON`);
      }
      return parseRenderFormAddresses(parsed, postcode, config.name);
    },

    /** Submit the form for one UPRN and return the HTML of the page it answers with. */
    async fetchResultPage(address: BinAddress): Promise<string> {
      if (!/^\d+$/.test(address.uprn)) throw new Error(`${config.name}: invalid UPRN`);
      const jar = new Jar();
      const page = await safeFetch(formUrl, { tag: config.tag });
      const pageHtml = page ? await page.text() : null;
      assertNotBlocked(page, pageHtml, config.name);
      jar.take(page!);
      if (!page!.ok) throw new Error(`${config.name} form HTTP ${page!.status} (${redactUrl(formUrl)})`);

      const fields = readRenderForm(pageHtml ?? '', config.name);
      fields[config.addressField] = `U${address.uprn}`;
      fields[`${config.addressField}-text`] = spacedPostcode(address.postcode ?? '');
      fields.Trigger = 'submit';

      const { res, body } = await post(submitUrl, fields, jar);
      assertNotBlocked(res, body, config.name);
      if (!res!.ok) {
        throw new Error(`${config.name} form submit HTTP ${res!.status} (${redactUrl(submitUrl)})`);
      }
      return body ?? '';
    },
  };
}
