/**
 * London Borough of Tower Hamlets bin day adapter.
 * GSS: E09000030
 *
 * Sack-based street-level service (no per-UPRN bins):
 *   Address: postcodes.io for BNG coords + admin_district guard; chained
 *            ArcGIS spatial query (Waste_RoadTimebanding FeatureServer)
 *            returns matching streets. Wrapped via jsonApiAdapter where
 *            the postcodes.io call is the primary; async parseAddresses
 *            chains the ArcGIS query and maps features → BinAddress.
 *   Collection: NO remote fetch — Tower Hamlets publishes no per-address
 *               schedule. We synthesise the next 6 weekdays (Mon–Sat) for
 *               general sacks and the next Monday for recycling. Stays
 *               hand-rolled because the factory model requires a URL.
 */

import type { BinAdapter } from './base';
import type { BinAddress, BinCollection } from '../types';
import { jsonApiAdapter } from '../factories/json-api';

const GSS_CODE = 'E09000030';

const POSTCODES_IO = 'https://api.postcodes.io/postcodes';
const ARCGIS_URL =
  'https://services1.arcgis.com/KZuCGRSe2K5BiG1Z/arcgis/rest/services/Waste_RoadTimebanding/FeatureServer/0/query';

const BROWSER_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 ' +
  '(KHTML, like Gecko) Chrome/134.0.0.0 Safari/537.36';

interface PostcodesIoResponse {
  status: number;
  result: {
    eastings: number | null;
    northings: number | null;
    admin_district: string;
  } | null;
}

interface ArcGISAttribute {
  OBJECTID: number;
  Street_Name: string;
  Property_Numbers: string | null;
}

interface ArcGISResponse {
  features?: Array<{ attributes: ArcGISAttribute }>;
}

function nextWeekdays(count: number): string[] {
  const dates: string[] = [];
  const d = new Date();
  d.setDate(d.getDate() + 1);
  while (dates.length < count) {
    if (d.getDay() !== 0) dates.push(d.toISOString().slice(0, 10));
    d.setDate(d.getDate() + 1);
  }
  return dates;
}

function nextMonday(): string {
  const d = new Date();
  const dow = d.getDay();
  const daysUntilMonday = dow === 0 ? 1 : (8 - dow) % 7 || 7;
  d.setDate(d.getDate() + daysUntilMonday);
  return d.toISOString().slice(0, 10);
}

const addressImpl = jsonApiAdapter({
  gss_code: GSS_CODE,

  addressUrl: (postcode) => {
    const encoded = encodeURIComponent(postcode.replace(/\s+/g, ''));
    return `${POSTCODES_IO}/${encoded}`;
  },
  addressRequestInit: () => ({ headers: { 'User-Agent': BROWSER_UA } }),
  parseAddresses: async (json, postcode): Promise<BinAddress[]> => {
    const data = json as PostcodesIoResponse;
    const r = data.result;
    if (!r || !r.eastings || !r.northings) return [];
    if (r.admin_district && !r.admin_district.toLowerCase().includes('tower hamlets')) {
      return [];
    }

    const params = new URLSearchParams({
      geometry: JSON.stringify({ x: r.eastings, y: r.northings }),
      geometryType: 'esriGeometryPoint',
      inSR: '27700',
      spatialRel: 'esriSpatialRelIntersects',
      distance: '400',
      units: 'esriSRUnit_Meter',
      where: "Residents='Yes'",
      outFields:
        'OBJECTID,Street_Name,Property_Numbers,Time_Band_AM,Time_Band_PM,Collection_AM,Collection_PM,Residents,Business',
      returnDistinctValues: 'false',
      resultRecordCount: '10',
      f: 'json',
    });

    const arcRes = await fetch(`${ARCGIS_URL}?${params}`, {
      headers: { 'User-Agent': BROWSER_UA, 'Accept': 'application/json' },
    }).catch(() => null);
    if (!arcRes || !arcRes.ok) return [];

    let arcData: ArcGISResponse;
    try { arcData = (await arcRes.json()) as ArcGISResponse; } catch { return []; }

    const streets = arcData.features?.map(f => f.attributes) ?? [];

    if (streets.length === 0) {
      return [{
        uprn: `${postcode.replace(/\s+/g, '_')}_general`,
        display: `${postcode} (daily sack collection)`,
        postcode,
      }];
    }

    const seen = new Set<string>();
    const out: BinAddress[] = [];
    for (const s of streets) {
      if (seen.has(s.Street_Name)) continue;
      seen.add(s.Street_Name);
      const propNumbers = s.Property_Numbers?.trim();
      const display = propNumbers
        ? `${s.Street_Name} (properties ${propNumbers})`
        : s.Street_Name;
      out.push({
        uprn: `${postcode.replace(/\s+/g, '_')}_${s.OBJECTID}`,
        display,
        postcode,
      });
    }
    return out;
  },

  // collectionUrl/parseCollections are unused — getCollections is overridden
  // below because Tower Hamlets has no per-address schedule API.
  collectionUrl: () => POSTCODES_IO,
  parseCollections: () => [],
});

export const towerHamletsAdapter: BinAdapter = {
  lookupAddresses: addressImpl.lookupAddresses,
  async getCollections(_address): Promise<BinCollection[]> {
    const out: BinCollection[] = [];
    for (const date of nextWeekdays(6)) {
      out.push({
        bin_type: 'general',
        date,
        colour: 'black',
        frequency: 'weekly',
        notes: 'Black sack — daily collection (Mon–Sat)',
      });
    }
    out.push({
      bin_type: 'recycling',
      date: nextMonday(),
      colour: 'clear',
      frequency: 'weekly',
      notes: 'Clear sack — weekly recycling collection',
    });
    return out;
  },
};

export { GSS_CODE as TOWER_HAMLETS_GSS_CODE };
