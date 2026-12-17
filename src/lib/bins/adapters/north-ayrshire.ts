/**
 * North Ayrshire Council bin day adapter.
 * GSS: S12000021
 *
 * Both steps use the council's public ArcGIS REST server
 * (www.maps.north-ayrshire.gov.uk), the same data behind its "Your
 * Location" map.
 *
 *   Address:    AGOL/CAG_VIEW/MapServer/0/query  (Corporate Address
 *               Gazetteer) where POSTCODE='KA1 1AA' AND LOGICAL_STATUS='1'
 *               → features[].attributes { UPRN (12-digit, zero-padded),
 *               ADDRESS }
 *   Collection: AGOL/YourLocationLive/MapServer/8/query (refuse
 *               collections table) where UPRN='<UPRN without leading
 *               zeros>' → one row with the next date per bin:
 *               BLUE/GREY/PURPLE/BROWN_DATE_TEXT as dd/mm/yyyy.
 *
 * Grey, blue and purple bins run on a three-weekly cycle; brown varies, so
 * frequency is left as 'unknown'.
 */

import type { BinAdapter } from './base';
import type { BinAddress, BinCollection } from '../types';
import { jsonApiAdapter } from '../factories/json-api';

export const GSS_CODE = 'S12000021';

const BASE = 'https://www.maps.north-ayrshire.gov.uk/arcgis/rest/services/AGOL';
const ADDRESS_URL = `${BASE}/CAG_VIEW/MapServer/0/query`;
const COLLECTION_URL = `${BASE}/YourLocationLive/MapServer/8/query`;

/** "ka11aa" / "KA1  1AA" → "KA1 1AA" (gazetteer stores the spaced form). */
export function formatPostcode(raw: string): string {
  const compact = raw.toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (compact.length < 5) return compact;
  return `${compact.slice(0, -3)} ${compact.slice(-3)}`;
}

interface ArcGisResponse {
  features?: { attributes?: Record<string, unknown> }[];
  error?: unknown;
}

const BINS: {
  field: string;
  bin_type: BinCollection['bin_type'];
  colour: string;
  notes: string;
}[] = [
  { field: 'GREY_DATE_TEXT',   bin_type: 'general',   colour: 'grey',   notes: 'Grey bin (general waste)' },
  { field: 'BLUE_DATE_TEXT',   bin_type: 'recycling', colour: 'blue',   notes: 'Blue bin (paper and card)' },
  { field: 'PURPLE_DATE_TEXT', bin_type: 'recycling', colour: 'purple', notes: 'Purple bin (glass, cans and plastic)' },
  { field: 'BROWN_DATE_TEXT',  bin_type: 'garden',    colour: 'brown',  notes: 'Brown bin (garden waste)' },
];

function ukToIso(text: unknown): string | null {
  if (typeof text !== 'string') return null;
  const m = text.trim().match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  if (!m) return null;
  return `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`;
}

export function parseNorthAyrshireAddresses(json: unknown, postcode: string): BinAddress[] {
  const features = (json as ArcGisResponse)?.features;
  if (!Array.isArray(features)) return [];
  const seen = new Set<string>();
  const out: BinAddress[] = [];
  for (const f of features) {
    const a = f.attributes ?? {};
    const uprn = typeof a.UPRN === 'string' ? a.UPRN.replace(/^0+/, '') : String(a.UPRN ?? '');
    const display = typeof a.ADDRESS === 'string' ? a.ADDRESS.trim() : '';
    if (!uprn || !display || seen.has(uprn)) continue;
    seen.add(uprn);
    out.push({ uprn, display, postcode });
  }
  out.sort((x, y) => x.display.localeCompare(y.display, 'en-GB', { numeric: true }));
  return out;
}

export function parseNorthAyrshireCollections(json: unknown): BinCollection[] {
  const row = (json as ArcGisResponse)?.features?.[0]?.attributes;
  if (!row) return [];
  const out: BinCollection[] = [];
  for (const bin of BINS) {
    const date = ukToIso(row[bin.field]);
    if (!date) continue;
    out.push({
      bin_type: bin.bin_type,
      date,
      colour: bin.colour,
      frequency: 'unknown',
      notes: bin.notes,
    });
  }
  out.sort((a, b) => a.date.localeCompare(b.date));
  return out;
}

export const northAyrshireAdapter: BinAdapter = jsonApiAdapter({
  gss_code: GSS_CODE,

  addressUrl: (postcode) => {
    const pc = formatPostcode(postcode);
    const params = new URLSearchParams({
      where: `POSTCODE='${pc}' AND LOGICAL_STATUS='1'`,
      outFields: 'UPRN,ADDRESS',
      returnGeometry: 'false',
      f: 'json',
    });
    return `${ADDRESS_URL}?${params}`;
  },
  parseAddresses: (json, postcode) => parseNorthAyrshireAddresses(json, formatPostcode(postcode)),

  collectionUrl: (address) => {
    const uprn = address.uprn.replace(/\D/g, '').replace(/^0+/, '');
    const params = new URLSearchParams({
      where: `UPRN='${uprn}'`,
      outFields: BINS.map((b) => b.field).join(','),
      returnGeometry: 'false',
      f: 'json',
    });
    return `${COLLECTION_URL}?${params}`;
  },
  parseCollections: (json) => parseNorthAyrshireCollections(json),
});

export { GSS_CODE as NORTH_AYRSHIRE_GSS_CODE };
