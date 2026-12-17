/**
 * Oldham Metropolitan Borough Council bin day adapter.
 * GSS: E08000004
 *
 *   Address: GET /Common/GetAddressList?term={pc}&type=Postcode → JSON
 *            [{UPRN, FULL_ADDRESS}, ...].
 *   Collection: GET /bincollectiondates/details?uprn={uprn} → HTML
 *               with .inline-wrapper blocks containing <th><b>type</b></th>
 *               and <td class="coltwo">DD/MM/YYYY</td>.
 *
 * Both GETs, no session — htmlScrapeAdapter (the address response is
 * parsed as JSON inside parseAddresses).
 */

import type { BinAddress, BinCollection } from '../types';
import { htmlScrapeAdapter } from '../factories/html-scrape';
import { inferBinType, inferColour } from './_verint-gm';
import { dedupeCollections } from '../parsing';

const GSS_CODE = 'E08000004';
const ADDRESS_URL = 'https://portal.oldham.gov.uk/Common/GetAddressList';
const COLLECTIONS_URL = 'https://portal.oldham.gov.uk/bincollectiondates/details';

const BROWSER_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 ' +
  '(KHTML, like Gecko) Chrome/134.0.0.0 Safari/537.36';

interface OldhamAddress {
  UPRN?: string;
  uprn?: string;
  FULL_ADDRESS?: string;
  full_address?: string;
  Address?: string;
  address?: string;
}

function parseDdMmYyyy(raw: string): string | null {
  const m = raw.match(/(\d{1,2})\/(\d{1,2})\/(\d{4})/);
  return m ? `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}` : null;
}

export const oldhamAdapter = htmlScrapeAdapter({
  gss_code: GSS_CODE,

  addressUrl: (postcode) =>
    `${ADDRESS_URL}?term=${encodeURIComponent(postcode)}&type=Postcode`,
  addressRequestInit: () => ({
    headers: {
      'User-Agent': BROWSER_UA,
      'Accept': 'application/json, */*',
      'Referer': 'https://portal.oldham.gov.uk/',
    },
  }),
  parseAddresses: (text, postcode): BinAddress[] => {
    let json: OldhamAddress[];
    try { json = JSON.parse(text) as OldhamAddress[]; } catch { return []; }
    if (!Array.isArray(json)) return [];

    const out: BinAddress[] = [];
    for (const item of json) {
      const uprn = String(item.UPRN ?? item.uprn ?? '').trim();
      const display = String(
        item.FULL_ADDRESS ?? item.full_address ?? item.Address ?? item.address ?? '',
      ).trim();
      if (!uprn || uprn === '0' || !display || /please select/i.test(display)) continue;
      out.push({ uprn, display, postcode });
    }
    return out;
  },

  collectionUrl: (address) => `${COLLECTIONS_URL}?uprn=${address.uprn}`,
  collectionRequestInit: () => ({
    headers: {
      'User-Agent': BROWSER_UA,
      'Accept': 'text/html,application/xhtml+xml',
      'Referer': 'https://portal.oldham.gov.uk/',
    },
  }),
  parseCollections: (html): BinCollection[] => {
    const collections: BinCollection[] = [];
    const today = new Date().toISOString().slice(0, 10);

    const blockRe = /<div[^>]+class="[^"]*inline-wrapper[^"]*"[^>]*>([\s\S]*?)<\/div>/gi;
    let bm: RegExpExecArray | null;
    while ((bm = blockRe.exec(html)) !== null) {
      const block = bm[1];
      const thM = block.match(/<th[^>]*>[\s\S]*?<b[^>]*>([\s\S]*?)<\/b>/i);
      const rawType = thM ? thM[1].replace(/<[^>]+>/g, '').trim() : '';
      if (!rawType) continue;

      const bin_type = inferBinType(rawType);
      const colour = inferColour(rawType);
      const dateRe = /<td[^>]+class="[^"]*coltwo[^"]*"[^>]*>([\s\S]*?)<\/td>/gi;
      let dm: RegExpExecArray | null;
      while ((dm = dateRe.exec(block)) !== null) {
        const raw = dm[1].replace(/<[^>]+>/g, '').trim();
        const iso = parseDdMmYyyy(raw);
        if (!iso || iso < today) continue;
        collections.push({
          bin_type, date: iso, colour, frequency: 'fortnightly', notes: rawType,
        });
      }
    }

    // Fallback: scan all dates with context-based inference.
    if (collections.length === 0) {
      for (const dm of html.matchAll(/(\d{1,2}\/\d{2}\/\d{4})/g)) {
        const iso = parseDdMmYyyy(dm[1]);
        if (!iso || iso < today) continue;
        const idx = dm.index ?? 0;
        const ctx = html.slice(Math.max(0, idx - 300), idx + dm[1].length);
        collections.push({
          bin_type: inferBinType(ctx),
          date: iso,
          colour: inferColour(ctx),
          frequency: 'unknown',
        });
      }
    }

    return dedupeCollections(collections);
  },

  dedupe: false,
});

export { GSS_CODE as OLDHAM_GSS_CODE };
