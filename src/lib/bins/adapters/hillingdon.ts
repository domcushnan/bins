/**
 * London Borough of Hillingdon bin day adapter.
 * GSS: E09000017
 *
 * Hillingdon's "Look up my collection day" page is a Granicus/Firmstep
 * form-builder, but the form is purely cosmetic — both lookups are
 * unauthenticated JSONP endpoints living under /apiserver. We bypass the
 * processsubmission flow (which kept resetting the pageSessionId to
 * zeroes after a CSRF rotation) and call the underlying JSON-RPC
 * services directly:
 *
 *   GET /apiserver/postcode?jsonrpc={"method":"postcodeSearch",
 *       "params":{"provider":"Postcode","postcode":"..."}}&callback=cb
 *     → cb({result: [{udprn, line1, line2, line3, line4, town, postcode, ...}]})
 *
 *   GET /apiserver/ajaxlibrary?jsonrpc={"method":
 *       "Hillingdon.DatasourceQueries.alloy.GetBinCollectionDay",
 *       "params":{"UPRN":"<udprn>"}}&callback=cb
 *     → cb({result: {success: true, collection: [...labels],
 *           collectionDay: "Tuesday",
 *           gardenWasteCollectionDate: "Tuesday 26 May"|"",
 *           christmastreecollectiondate: ""|"..."}})
 *
 * The collection response is day-of-week + bin labels (no per-bin dates),
 * so we project the day-of-week onto the next ~8 weekly occurrences for
 * non-garden bins and use the dated gardenWasteCollectionDate when
 * present. Both endpoints are CORS-open and require no session.
 */

import type { BinAddress, BinCollection } from '../types';
import { jsonApiAdapter } from '../factories/json-api';
import {hillingdonDays} from './_london-holidays';
import {londonDateKey} from '../collection-time';
import { dedupeCollections, parseNextWeekday } from '../parsing';

export const HILLINGDON_GSS_CODE = 'E09000017';

const POSTCODE_API = 'https://www.hillingdon.gov.uk/apiserver/postcode';
const AJAXLIB_API = 'https://www.hillingdon.gov.uk/apiserver/ajaxlibrary';
const REFERER = 'https://www.hillingdon.gov.uk/article/1171/Look-up-my-collection-day';

interface HillingdonPostcodeRow {
  udprn?: string | number;
  line1?: string;
  line2?: string;
  line3?: string;
  line4?: string;
  town?: string;
  postcode?: string;
  houseNumber?: string | number;
  houseName?: string;
  llpg_street?: string;
  llpg_posttown?: string;
}

interface HillingdonPostcodeResp {
  result?: HillingdonPostcodeRow[];
  error?: { message?: string };
}

interface HillingdonCollectionResp {
  result?: {
    success?: boolean;
    collection?: string[];
    collectionDay?: string;
    gardenWasteCollectionDate?: string;
    christmastreecollectiondate?: string;
  };
  error?: unknown;
}

const BIN_TYPE_MAP: Array<[RegExp, BinCollection['bin_type']]> = [
  [/food/i, 'food'],
  [/dry\s+mixed\s+recycl|recycl/i, 'recycling'],
  [/garden|green\s*waste/i, 'garden'],
  [/glass/i, 'glass'],
  [/clinical|medical/i, 'clinical'],
  [/household\s+waste|rubbish|residual|general|black|refuse/i, 'general'],
];

const COLOUR_MAP: Array<[RegExp, string]> = [
  [/black|rubbish|residual|household/i, 'black'],
  [/blue|recycl/i, 'blue'],
  [/green|garden/i, 'green'],
  [/brown|food/i, 'brown'],
  [/glass/i, 'clear'],
];

function inferBinType(t: string): BinCollection['bin_type'] {
  for (const [re, type] of BIN_TYPE_MAP) if (re.test(t)) return type;
  return 'other';
}

function inferColour(t: string): string {
  for (const [re, c] of COLOUR_MAP) if (re.test(t)) return c;
  return 'unknown';
}

const DAY_NAMES: Record<string, number> = {
  sunday: 0, monday: 1, tuesday: 2, wednesday: 3,
  thursday: 4, friday: 5, saturday: 6,
};

export function hillingdonWeekly(day:number,now=new Date()){
  const today=londonDateKey(now);
  const rows:Pick<BinCollection,'date'|'dateSource'>[]=[];
  for(let offset=-3;offset<=56 && rows.length<8;offset++){
    const dt=new Date(Date.parse(today)+offset*86400000);
    if(dt.getUTCDay()!==day) continue;
    const normal=dt.toISOString().slice(0,10);
    const date=hillingdonDays[normal]??normal;
    if(date>=today) rows.push({date,dateSource:hillingdonDays[normal]?'holiday':'estimate'});
  }
  return rows;
}

function buildAddressDisplay(row: HillingdonPostcodeRow, fallbackPc: string): string {
  const parts: string[] = [];
  for (const k of ['line1', 'line2', 'line3', 'line4'] as const) {
    const v = row[k];
    if (v && String(v).trim()) parts.push(String(v).trim());
  }
  const town = row.town?.trim() || row.llpg_posttown?.trim();
  if (town) parts.push(town);
  const pc = (row.postcode ?? fallbackPc).trim();
  if (pc) parts.push(pc);
  return parts.filter(Boolean).join(', ');
}

/** JSONP unwrapper: `cb(...)` → `...` (idempotent if response is plain JSON). */
function unwrapJsonp(text: string): string {
  const m = text.match(/^\s*[a-zA-Z_$][\w$]*\s*\(([\s\S]*)\)\s*;?\s*$/);
  return m ? m[1] : text;
}

const COMMON_HEADERS = {
  'Accept': 'text/javascript, application/javascript, */*',
  'Referer': REFERER,
};

export const hillingdonAdapter = jsonApiAdapter({
  gss_code: HILLINGDON_GSS_CODE,
  unwrapResponse: unwrapJsonp,

  addressUrl: (postcode): string => {
    const jsonrpc = JSON.stringify({
      id: Math.floor(Math.random() * 1e8),
      method: 'postcodeSearch',
      params: { provider: 'Postcode', postcode },
    });
    return `${POSTCODE_API}?jsonrpc=${encodeURIComponent(jsonrpc)}&callback=cb`;
  },
  addressRequestInit: () => ({ headers: COMMON_HEADERS }),
  parseAddresses: (json, postcode): BinAddress[] => {
    const resp = json as HillingdonPostcodeResp;
    const rows = resp?.result;
    if (!Array.isArray(rows)) return [];

    const out: BinAddress[] = [];
    for (const row of rows) {
      const udprn = row.udprn != null ? String(row.udprn).trim() : '';
      if (!udprn) continue;
      const display = buildAddressDisplay(row, postcode);
      if (!display) continue;
      out.push({
        uprn: udprn,
        display,
        postcode: (row.postcode ?? postcode).trim().toUpperCase(),
      });
    }
    return out;
  },

  collectionUrl: (address): string => {
    const jsonrpc = JSON.stringify({
      id: Math.floor(Math.random() * 1e8),
      method: 'Hillingdon.DatasourceQueries.alloy.GetBinCollectionDay',
      params: { UPRN: address.uprn },
    });
    return `${AJAXLIB_API}?jsonrpc=${encodeURIComponent(jsonrpc)}&callback=cb`;
  },
  collectionRequestInit: () => ({ headers: COMMON_HEADERS }),
  parseCollections: (json): BinCollection[] => {
    const resp = json as HillingdonCollectionResp;
    const data = resp?.result;
    if (!data || data.success === false) return [];

    const labels = Array.isArray(data.collection) ? data.collection : [];
    const dayName = (data.collectionDay ?? '').trim().toLowerCase();
    const dow = DAY_NAMES[dayName];
    if (dow === undefined) return [];

    const weeklyDates = hillingdonWeekly(dow);
    const gardenIso = parseNextWeekday((data.gardenWasteCollectionDate ?? '').split('(')[0]);

    const out: BinCollection[] = [];
    for (const raw of labels) {
      // "Garden Waste ( - 31/05/2026 23:59)" → strip parens for type/colour.
      const label = String(raw ?? '').replace(/\s*\(.*?\)\s*/g, ' ').trim();
      if (!label) continue;

      const bin_type = inferBinType(label);
      const colour = inferColour(label);

      if (bin_type === 'garden') {
        // Garden waste is a separate subscription with its own next-date;
        // emit only that single dated entry rather than projecting weekly.
        if (gardenIso) {
          out.push({
            bin_type,
            date: gardenIso,
            colour,
            frequency: 'unknown', dateSource:'council',
            notes: label,
          });
        }
        continue;
      }

      // Project this label onto the next 8 weekly collection dates.
      for (const visit of weeklyDates) {
        out.push({
          bin_type,
          ...visit,
          colour,
          frequency: 'weekly',
          notes: label,
        });
      }
    }
    return dedupeCollections(out);
  },
});
