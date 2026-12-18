/**
 * London Borough of Havering bin day adapter.
 * GSS: E09000016
 *
 * Two endpoints on api-prd.havering.gov.uk with DIFFERENT auth headers
 * per call — unlocked by jsonApiAdapter's per-call requestInit:
 *   1. GET /Address/Search?gazetteer=LLPG&search={pc}
 *      Header: ServiceId: <HAVERING_ADDRESS_SERVICE_ID>
 *      → [{ NlpgUprn, FullAddressPostcode, FullAddress }]
 *   2. POST /whitespace/GetCollectionByUprnAndDate
 *      Header: Ocp-Apim-Subscription-Key: <HAVERING_WHITESPACE_KEY>
 *      Body: { getCollectionByUprnAndDate: { getCollectionByUprnAndDateInput:
 *               { uprn, nextCollectionFromDate } } }
 *      → { getCollectionByUprnAndDateResponse: { ... Collections: [{ service, date }] } }
 *
 * Both API gateway keys are public (embedded in council's portal JS); they are
 * supplied through environment variables rather than committed here.
 */

import type { BinAddress, BinCollection } from '../types';
import { haveringRounds } from '../havering-rounds';
import { collectionDateKey, londonDateKey } from '../collection-time';
import { jsonApiAdapter } from '../factories/json-api';
import { dedupeCollections } from '../parsing';

const GSS_CODE = 'E09000016';

const APIM_BASE = 'https://api-prd.havering.gov.uk';
// Havering's portal embeds these gateway keys in its public JavaScript. They are
// read from the environment so they can be rotated without a code change:
// copy the current values from the council's own bin-day page into
// HAVERING_ADDRESS_SERVICE_ID and HAVERING_WHITESPACE_KEY.
function haveringKey(name: 'HAVERING_ADDRESS_SERVICE_ID' | 'HAVERING_WHITESPACE_KEY'): string {
  const value = process.env[name];
  if (!value) throw new Error(`Havering adapter not configured (${name})`);
  return value;
}

interface AddressItem {
  NlpgUprn: string;
  FullAddressPostcode: string;
  FullAddress?: string;
}

interface CollectionEntry { service: string; date: string }
interface WhitespaceResponse {
  getCollectionByUprnAndDateResponse?: {
    getCollectionByUprnAndDateResult?: {
      successFlag?: boolean;
      Collections?: CollectionEntry[];
    };
  };
}

const BIN_TYPE_PATTERNS: ReadonlyArray<readonly [RegExp, BinCollection['bin_type']]> = [
  [/food/i, 'food'],
  [/garden/i, 'garden'],
  [/glass/i, 'glass'],
  [/recycl/i, 'recycling'],
  [/clinical|medical/i, 'clinical'],
  [/domestic|rubbish|general|residual|household/i, 'general'],
];

const COLOUR_PATTERNS: ReadonlyArray<readonly [RegExp, string]> = [
  [/garden/i, 'green'],
  [/glass/i, 'clear'],
  [/recycl/i, 'orange'],
  [/food/i, 'brown'],
  [/domestic|household/i, 'black'],
];

function inferBinType(s: string): BinCollection['bin_type'] {
  for (const [re, t] of BIN_TYPE_PATTERNS) if (re.test(s)) return t;
  return 'other';
}
function inferColour(s: string): string {
  for (const [re, c] of COLOUR_PATTERNS) if (re.test(s)) return c;
  return 'unknown';
}

/** "12/05/2026 00:00:00" → "2026-05-12" */
function parseHaveringDate(raw: string): string | null {
  const m = raw.trim().match(/^(\d{2})\/(\d{2})\/(\d{4})/);
  return m ? collectionDateKey(`${m[3]}-${m[2]}-${m[1]}`) : null;
}

export const haveringAdapter = jsonApiAdapter({
  gss_code: GSS_CODE,

  addressUrl: (postcode) =>
    `${APIM_BASE}/Address/Search?gazetteer=LLPG&search=${encodeURIComponent(postcode)}`,

  // Per-call auth header for address search (ServiceId).
  addressRequestInit: () => ({
    headers: { 'Accept': 'application/json', 'ServiceId': haveringKey('HAVERING_ADDRESS_SERVICE_ID') },
  }),

  parseAddresses: (json, postcode): BinAddress[] => {
    if (!Array.isArray(json)) return [];
    return (json as AddressItem[])
      .filter(a => a.NlpgUprn && a.FullAddressPostcode)
      .map(a => ({
        uprn: String(a.NlpgUprn),
        display: (a.FullAddressPostcode ?? a.FullAddress ?? '').trim(),
        postcode,
      }));
  },

  collectionUrl: () => `${APIM_BASE}/whitespace/GetCollectionByUprnAndDate`,

  // Per-call POST body + Ocp-Apim-Subscription-Key auth header.
  collectionRequestInit: (address) => ({
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Ocp-Apim-Subscription-Key': haveringKey('HAVERING_WHITESPACE_KEY'),
    },
    body: JSON.stringify({
      getCollectionByUprnAndDate: {
        getCollectionByUprnAndDateInput: {
          uprn: address.uprn,
          nextCollectionFromDate: londonDateKey(new Date()),
        },
      },
    }),
  }),

  parseCollections: (json): BinCollection[] => {
    const result = (json as WhitespaceResponse)?.getCollectionByUprnAndDateResponse
      ?.getCollectionByUprnAndDateResult;
    if (!result?.successFlag || !Array.isArray(result.Collections)) return [];

    const today = londonDateKey(new Date());
    const cutoff = new Date(today);
    cutoff.setUTCDate(cutoff.getUTCDate() + 56);
    const cutoffStr = cutoff.toISOString().slice(0, 10);

    // Group by service to infer frequency
    const byService = new Map<string, string[]>();
    for (const entry of result.Collections) {
      const iso = parseHaveringDate(entry.date);
      if (!iso || iso < today || iso > cutoffStr) continue;
      if (!byService.has(entry.service)) byService.set(entry.service, []);
      byService.get(entry.service)!.push(iso);
    }

    const out: BinCollection[] = [];
    for (const [service, dates] of byService) {
      const sorted = [...new Set(dates)].sort();
      let frequency: BinCollection['frequency'] = 'unknown';
      if (sorted.length >= 2) {
        const gap = Math.round(
          (new Date(sorted[1]).getTime() - new Date(sorted[0]).getTime()) / 86400000,
        );
        frequency =
          gap <= 8 ? 'weekly' :
          gap <= 16 ? 'fortnightly' :
          gap <= 35 ? 'monthly' : 'unknown';
      }
      const bin_type = inferBinType(service);
      const colour = inferColour(service);
      for (const date of sorted) out.push({ bin_type, date, colour, frequency });
    }
    return haveringRounds(dedupeCollections(out));
  },
});

export { GSS_CODE as HAVERING_GSS_CODE };
