/**
 * London Borough of Harrow bin day adapter.
 * GSS: E09000015
 *
 * Custom AJAX API on the council CMS.
 *
 *   Address: POST /ajax/address with q=PC&harrowUid=...
 *            (commonly returns empty server-side; falls back to a UPRN
 *            placeholder — preserved as productive A-UX.)
 *   Collection: GET /ajax/bins?u={UPRN}&r=12345 → JSON
 *               results.collections.all[{binType, eventTime, collected}].
 */

import type { BinAdapter } from './base';
import type { BinAddress, BinCollection } from '../types';
import { jsonApiAdapter } from '../factories/json-api';
import { dedupeCollections } from '../parsing';

export const HARROW_GSS_CODE = 'E09000015';

const BASE = 'https://www.harrow.gov.uk';
const ADDRESS_URL = `${BASE}/ajax/address`;
const BINS_URL = `${BASE}/ajax/bins`;

const BROWSER_UA =
  'Mozilla/5.0 (Windows NT 6.1; Win64; x64) AppleWebKit/537.36 ' +
  '(KHTML, like Gecko) Chrome/134.0.0.0 Safari/537.36';

interface HarrowAddressResult {
  UPRN: string;
  Display_Address: string;
  Post_Code: string;
}

interface HarrowCollectionEvent {
  binType: string;
  eventTime: string;
  eventType?: string;
  collected?: string;
}

const BIN_TYPE_MAP: Record<string, BinCollection['bin_type']> = {
  food: 'food',
  recyclables: 'recycling',
  recycling: 'recycling',
  garden: 'garden',
  residual: 'general',
  general: 'general',
  glass: 'glass',
};

const COLOUR_MAP: Record<string, string> = {
  food: 'brown',
  recyclables: 'blue',
  recycling: 'blue',
  garden: 'green',
  residual: 'black',
  general: 'black',
  glass: 'clear',
};

function inferBinType(raw: string): BinCollection['bin_type'] {
  return BIN_TYPE_MAP[raw.toLowerCase().trim()] ?? 'other';
}
function inferColour(raw: string): string {
  return COLOUR_MAP[raw.toLowerCase().trim()] ?? 'unknown';
}

const collectionImpl = jsonApiAdapter({
  gss_code: HARROW_GSS_CODE,

  // lookupAddresses replaced below — point at a no-op URL.
  addressUrl: () => BASE,
  parseAddresses: () => [],

  collectionUrl: (address) =>
    `${BINS_URL}?u=${encodeURIComponent(address.uprn)}&r=12345`,
  collectionRequestInit: () => ({
    headers: {
      'User-Agent': BROWSER_UA,
      'Accept': 'application/json',
      'Referer': `${BASE}/bins-waste-recycling`,
    },
  }),
  parseCollections: (json): BinCollection[] => {
    const data = json as { results?: { collections?: { all?: HarrowCollectionEvent[] } } };
    const allEvents = data?.results?.collections?.all;
    if (!Array.isArray(allEvents) || allEvents.length === 0) return [];

    const today = new Date().toISOString().slice(0, 10);
    const cutoff = new Date();
    cutoff.setDate(cutoff.getDate() + 56);
    const cutoffStr = cutoff.toISOString().slice(0, 10);

    const byType = new Map<string, string[]>();
    for (const event of allEvents) {
      if (event.collected === 'true') continue;
      if (event.eventType && !event.eventType.toUpperCase().includes('COLLECTION DUE')) continue;
      const iso = event.eventTime?.slice(0, 10);
      if (!iso || iso < today || iso > cutoffStr) continue;

      const list = byType.get(event.binType) ?? [];
      list.push(iso);
      byType.set(event.binType, list);
    }

    const out: BinCollection[] = [];
    for (const [binType, dates] of byType) {
      dates.sort();
      const bin_type = inferBinType(binType);
      const colour = inferColour(binType);
      let frequency: BinCollection['frequency'] = 'unknown';
      if (dates.length >= 2) {
        const gap = Math.round(
          (new Date(dates[1]).getTime() - new Date(dates[0]).getTime()) / 86400000,
        );
        frequency = gap <= 8 ? 'weekly' : gap <= 16 ? 'fortnightly' : gap <= 35 ? 'monthly' : 'unknown';
      }
      for (const date of dates) out.push({ bin_type, date, colour, frequency });
    }
    return dedupeCollections(out);
  },
});

async function tryAjaxAddress(postcode: string): Promise<BinAddress[]> {
  const res = await fetch(ADDRESS_URL, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded',
      'User-Agent': BROWSER_UA,
      'X-Requested-With': 'XMLHttpRequest',
      'Accept': 'application/json',
      'Referer': `${BASE}/bins-waste-recycling`,
    },
    body: new URLSearchParams({
      q: postcode.replace(/\s+/, ''),
      harrowUid: 'harrow-adapter',
    }).toString(),
  }).catch(() => null);
  if (!res || !res.ok) return [];

  const data = (await res.json().catch(() => null)) as { results?: HarrowAddressResult[] } | null;
  if (!Array.isArray(data?.results)) return [];

  return data.results
    .filter(r => r.UPRN && r.Display_Address)
    .map(r => ({
      uprn: String(r.UPRN),
      display: r.Display_Address.trim(),
      postcode: r.Post_Code ?? postcode,
    }));
}

export const harrowAdapter: BinAdapter = {
  async lookupAddresses(postcode: string): Promise<BinAddress[]> {
    const pc = postcode.trim().toUpperCase().replace(/\s+/, ' ');
    const ajax = await tryAjaxAddress(pc);
    if (ajax.length > 0) return ajax;
    return [{
      uprn: '',
      display: `${pc} — enter your UPRN (find at https://uprn.uk)`,
      postcode: pc,
    }];
  },
  getCollections: collectionImpl.getCollections,
};
