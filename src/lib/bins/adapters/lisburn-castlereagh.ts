/**
 * Lisburn and Castlereagh City Council bin day adapter.
 * GSS: N09000007
 *
 * ISL Fusion platform (same shape as Fermanagh & Omagh):
 *   1. /address/{postcode}      → { html: "<ul><li><a href='/view/{id}/'>...</a></li>..." }
 *   2. /calendar/{id}/{date}    → { nextCollections: { collections: { [date]: { collections: { [uid]: { name } } } } } }
 */

import type { BinAddress, BinCollection } from '../types';
import { jsonApiAdapter } from '../factories/json-api';

export const GSS_CODE = 'N09000007';

const BASE_URL = 'https://lisburn.isl-fusion.com';

interface IslFusionAddressResponse { html?: string }
interface IslFusionCalendar { name: string }
interface IslFusionCalendarResponse {
  error?: boolean;
  nextCollections?: {
    collections?: Record<string, { date: string; collections?: Record<string, IslFusionCalendar> }>;
  };
}

function mapBinName(name: string): { bin_type: BinCollection['bin_type']; colour: string; frequency: BinCollection['frequency'] } {
  const n = name.toLowerCase().replace(/[\s_-]/g, '');
  if (/recycl|blue/.test(n)) return { bin_type: 'recycling', colour: 'blue', frequency: 'fortnightly' };
  if (/brown|compost|garden/.test(n)) return { bin_type: 'garden', colour: 'brown', frequency: 'fortnightly' };
  if (/food|caddy/.test(n)) return { bin_type: 'food', colour: 'green', frequency: 'weekly' };
  if (/glass/.test(n)) return { bin_type: 'glass', colour: 'green', frequency: 'monthly' };
  if (/residual|landfill|general|grey|black/.test(n)) return { bin_type: 'general', colour: 'grey', frequency: 'fortnightly' };
  if (/clinical/.test(n)) return { bin_type: 'clinical', colour: 'yellow', frequency: 'monthly' };
  return { bin_type: 'other', colour: 'unknown', frequency: 'unknown' };
}

export const lisburnCastlereaughAdapter = jsonApiAdapter({
  gss_code: GSS_CODE,

  addressUrl: (postcode) => `${BASE_URL}/address/${encodeURIComponent(postcode)}`,

  parseAddresses: (json, postcode): BinAddress[] => {
    const data = json as IslFusionAddressResponse;
    if (!data.html) return [];
    const out: BinAddress[] = [];
    const linkRe = /<a\s+href="\/view\/([^/]+)\/"[^>]*>([^<]+)<\/a>/gi;
    let m: RegExpExecArray | null;
    while ((m = linkRe.exec(data.html)) !== null) {
      const id = m[1].trim();
      const display = m[2].trim().replace(/&amp;/g, '&').replace(/&#x27;/g, "'");
      if (id) out.push({ uprn: id, display, postcode });
    }
    return out;
  },

  collectionUrl: (address) =>
    `${BASE_URL}/calendar/${encodeURIComponent(address.uprn)}/${new Date().toISOString().slice(0, 10)}`,

  parseCollections: (json): BinCollection[] => {
    const data = json as IslFusionCalendarResponse;
    if (data.error || !data.nextCollections?.collections) return [];
    const today = new Date().toISOString().slice(0, 10);
    const out: BinCollection[] = [];
    const seen = new Set<string>();
    for (const dateEntry of Object.values(data.nextCollections.collections)) {
      if (!dateEntry.date || dateEntry.date < today) continue;
      for (const col of Object.values(dateEntry.collections ?? {})) {
        const { bin_type, colour, frequency } = mapBinName(col.name);
        const key = `${dateEntry.date}:${bin_type}`;
        if (seen.has(key)) continue;
        seen.add(key);
        out.push({ bin_type, date: dateEntry.date, colour, frequency, notes: col.name });
      }
    }
    out.sort((a, b) => a.date.localeCompare(b.date));
    return out;
  },

  requestInit: {
    headers: { 'Accept': 'application/json', 'Referer': 'https://www.lisburncastlereagh.gov.uk/' },
  },
});
