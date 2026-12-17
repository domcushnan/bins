/**
 * Central Bedfordshire Council bin day adapter.
 * GSS: E06000056
 *
 * Custom HTML form on the council website — same URL for both calls,
 * form-encoded POST body, HTML response.
 *
 *   1. POST { postcode }                              → <select> w/ UPRN options
 *   2. POST { postcode, address (UPRN), address_text } → <div id="collections">
 */

import type { BinAddress, BinCollection } from '../types';
import { htmlScrapeAdapter } from '../factories/html-scrape';
import {
  inferBinTypeWith,
  inferColourWith,
  parseUkDate,
} from '../parsing';

export const GSS_CODE = 'E06000056';

const LOOKUP_URL =
  'https://www.centralbedfordshire.gov.uk/info/163/bins_and_waste_collections_-_check_bin_collection_days';

// Council uses "Domestic" for general waste — extend the shared patterns.
const BIN_TYPE_EXTRA: ReadonlyArray<readonly [RegExp, BinCollection['bin_type']]> = [
  [/domestic/i, 'general'],
];
const COLOUR_EXTRA: ReadonlyArray<readonly [RegExp, string]> = [
  [/domestic/i, 'black'],
];

const BASE_HEADERS = {
  'Origin': 'https://www.centralbedfordshire.gov.uk',
  'Referer': LOOKUP_URL,
};

function formInit(body: Record<string, string>): RequestInit {
  return {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams(body).toString(),
  };
}

function parseAddresses(html: string, postcode: string): BinAddress[] {
  const out: BinAddress[] = [];
  // CBC uses single OR double-quoted option values.
  const optRe = /<option\s+value=['"](\d+)['"][^>]*>([^<]+)<\/option>/gi;
  let m: RegExpExecArray | null;
  while ((m = optRe.exec(html)) !== null) {
    const uprn = m[1];
    const display = m[2].replace(/&amp;/g, '&').replace(/&#\d+;/g, ' ').trim();
    if (uprn && uprn !== '0' && display) out.push({ uprn, display, postcode });
  }
  return out;
}

function parseCollections(html: string): BinCollection[] {
  const collectionsMatch = html.match(/<div[^>]+id="collections"[^>]*>([\s\S]*?)<\/div>/i);
  const section = collectionsMatch ? collectionsMatch[1] : html;

  const text = section
    .replace(/<script[^>]*>[\s\S]*?<\/script>/gi, '')
    .replace(/<style[^>]*>[\s\S]*?<\/style>/gi, '');

  const today = new Date().toISOString().slice(0, 10);
  const cutoff = new Date();
  cutoff.setDate(cutoff.getDate() + 56);
  const cutoffStr = cutoff.toISOString().slice(0, 10);

  const out: BinCollection[] = [];

  const h3Re = /<h3[^>]*>([^<]+)<\/h3>([\s\S]*?)(?=<h3|$)/gi;
  let h3: RegExpExecArray | null;
  while ((h3 = h3Re.exec(text)) !== null) {
    const iso = parseUkDate(h3[1]);
    if (!iso || iso < today || iso > cutoffStr) continue;

    const block = h3[2];
    const binLabels: string[] = [];

    const pRe = /<p[^>]*>([\s\S]*?)<\/p>/gi;
    let p: RegExpExecArray | null;
    while ((p = pRe.exec(block)) !== null) {
      const t = p[1].replace(/<[^>]+>/g, '').replace(/&amp;/g, '&').trim();
      if (t) binLabels.push(t);
    }

    // Fallback when layout uses <br> instead of <p>
    if (binLabels.length === 0) {
      for (const line of block.replace(/<[^>]+>/g, '\n').split('\n')) {
        const t = line.replace(/&amp;/g, '&').trim();
        if (t.length > 3) binLabels.push(t);
      }
    }

    for (const label of binLabels) {
      out.push({
        bin_type: inferBinTypeWith(BIN_TYPE_EXTRA, label),
        date: iso,
        colour: inferColourWith(COLOUR_EXTRA, label),
        frequency: 'fortnightly',
      });
    }
  }

  return out;
}

export const centralBedfordshireAdapter = htmlScrapeAdapter({
  gss_code: GSS_CODE,
  addressUrl: () => LOOKUP_URL,
  addressRequestInit: (postcode) => formInit({ postcode }),
  parseAddresses,
  collectionUrl: () => LOOKUP_URL,
  collectionRequestInit: (address) =>
    formInit({
      postcode: address.postcode,
      address: address.uprn,
      address_text: address.display,
    }),
  parseCollections,
  baseHeaders: BASE_HEADERS,
});

export { GSS_CODE as CENTRAL_BEDFORDSHIRE_GSS_CODE };
