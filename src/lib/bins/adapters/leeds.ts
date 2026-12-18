/**
 * Leeds City Council bin day adapter.
 * GSS: E08000035
 *
 * Two public APIs on api.leeds.gov.uk (subscription-key auth via header):
 *   1. /public/addresses/v1/addresses?query={pc}
 *      → [{ lpiKey, uprn, displayAddress, postcode }]   (filter to lpiKey 4720L*)
 *   2. /public/waste/v1/BinsDays?uprn={uprn}&startDate=...&endDate=...
 *      → [{ date, type }]   type ∈ "Black" | "Green" | "Brown" | "BrownFoodGardenCombined"
 *
 * Subscription key is public (embedded in Leeds' own website JS).
 */

import type { BinAddress, BinCollection } from '../types';
import { jsonApiAdapter } from '../factories/json-api';
import {londonDateKey} from '../collection-time';
import { dedupeCollections, parseUkDate } from '../parsing';

export const LEEDS_GSS_CODE = 'E08000035';

const ADDRESS_API = 'https://api.leeds.gov.uk/public/addresses/v1/addresses';
const BINS_API = 'https://api.leeds.gov.uk/public/waste/v1/BinsDays';
// Leeds' public waste API needs the subscription key its own website uses.
// Supply it as LEEDS_API_SUBSCRIPTION_KEY.
function leedsKey(): string {
  const value = process.env.LEEDS_API_SUBSCRIPTION_KEY;
  if (!value) throw new Error('Leeds adapter not configured (LEEDS_API_SUBSCRIPTION_KEY)');
  return value;
}

function leedsInit(): RequestInit {
  return { headers: { 'Ocp-Apim-Subscription-Key': leedsKey(), 'Accept': 'application/json' } };
}

interface LeedsAddress {
  lpiKey: string;
  uprn: string;
  displayAddress: string;
  postcode?: string;
}

interface LeedsBinItem {
  date?: string;
  type?: string;
  binType?: string;
  collectionDate?: string;
}

// Leeds-specific enum mapping (their type strings are canonical).
const LEEDS_TYPE_MAP: Record<string, { bin_type: BinCollection['bin_type']; colour: string }> = {
  Black: { bin_type: 'general', colour: 'black' },
  Green: { bin_type: 'recycling', colour: 'green' },
  Brown: { bin_type: 'garden', colour: 'brown' },
  BrownFoodGardenCombined: { bin_type: 'garden', colour: 'brown' },
};

function nextWindow(): { start: string; end: string } {
  const start=londonDateKey(new Date());
  // Match the 24-week window requested by the council's public checker.
  const end=new Date(Date.parse(start)+168*86400000).toISOString().slice(0,10);
  return {start,end};
}

export const leedsAdapter = jsonApiAdapter({
  gss_code: LEEDS_GSS_CODE,

  addressUrl: (postcode) => `${ADDRESS_API}?query=${encodeURIComponent(postcode)}`,

  parseAddresses: (json, postcode): BinAddress[] => {
    if (!Array.isArray(json)) return [];
    // Filter to Leeds proper (lpiKey prefix "4720L"); the API returns
    // addresses from neighbouring districts in the same search.
    return (json as LeedsAddress[])
      .filter(a => a.lpiKey?.startsWith('4720L') && a.uprn && a.displayAddress)
      .map(a => ({
        uprn: String(a.uprn),
        display: a.displayAddress.trim(),
        postcode: a.postcode ?? postcode,
      }));
  },

  collectionUrl: (address) => {
    const { start, end } = nextWindow();
    const params = new URLSearchParams({ uprn: address.uprn, startDate: start, endDate: end });
    return `${BINS_API}?${params.toString()}`;
  },

  parseCollections: (json): BinCollection[] => {
    const items: LeedsBinItem[] = Array.isArray(json)
      ? (json as LeedsBinItem[])
      : ((json as Record<string, unknown>)?.['collections'] as LeedsBinItem[] | undefined) ?? [];

    const out: BinCollection[] = [];
    const {start,end}=nextWindow();
    for (const item of items) {
      const rawDate = String(item.date ?? item.collectionDate ?? '');
      const iso = rawDate ? rawDate.slice(0, 10) : '';
      if (!/^\d{4}-\d{2}-\d{2}$/.test(iso) || !parseUkDate(iso) || iso<start || iso>end) continue;

      const rawType = String(item.type ?? item.binType ?? '');
      const mapped = LEEDS_TYPE_MAP[rawType];
      const bin_type = mapped?.bin_type ?? 'other';
      const colour = mapped?.colour ?? 'unknown';
      // The date list does not specify an interval. Holiday shifts vary by service.
      out.push({bin_type,date:iso,colour,frequency:'unknown',dateSource:'council',notes:rawType || undefined});
    }
    return dedupeCollections(out);
  },

  // Read the key per call so a missing key only breaks Leeds, not the build.
  addressRequestInit: () => leedsInit(),
  collectionRequestInit: () => leedsInit(),
});
