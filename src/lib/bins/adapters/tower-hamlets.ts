/**
 * London Borough of Tower Hamlets bin day adapter.
 * GSS: E09000030
 *
 * Postcode centre → nearby residential time bands from the council map.
 * A postcode alone does not establish coverage. Match the signed street
 * section and property range. Both sack types are collected twice daily.
 * https://www.towerhamlets.gov.uk/lgnl/environment_and_waste/recycling_and_waste/Waste-services/Household-waste-and-recycling/Time-banding/Timed-waste-collections.aspx
 */
import {londonDateKey} from '../collection-time';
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
  Time_Band_AM?:string;
  Time_Band_PM?:string;
}

interface ArcGISResponse {
  features?: Array<{ attributes: ArcGISAttribute }>;
}

function band(raw?:string){
  const m=raw?.trim().match(/^([01]?\d|2[0-3])[:.]([0-5]\d)\s*[-–]\s*([01]?\d|2[0-3])[:.]([0-5]\d)$/);
  if(!m) return null;
  const start=m[1].padStart(2,'0')+':'+m[2];
  const end=m[3].padStart(2,'0')+':'+m[4];
  return start<end ? start+'–'+end : null;
}

export function towerChoices(streets:ArcGISAttribute[],postcode:string){
  const offers=new Map<string,BinAddress>();
  for(const row of streets){
    const am=band(row.Time_Band_AM);
    const pm=band(row.Time_Band_PM);
    const street=row.Street_Name?.trim();
    if(!street||!am||!pm||!Number.isInteger(row.OBJECTID)) continue;
    const range=row.Property_Numbers?.trim();
    const display=street+(range?' (properties '+range+')':'')+' · '+am+' and '+pm;
    if(offers.has(display)) continue;
    offers.set(display,{uprn:'th-'+postcode.replace(/\s/g,'')+'-'+row.OBJECTID,display,postcode});
  }
  return [...offers.values()];
}

export function towerDates(offer:BinAddress,now=new Date()){
  const times=offer.display.split(' · ').at(-1);
  if(!times || !/^\d\d:\d\d–\d\d:\d\d and \d\d:\d\d–\d\d:\d\d$/.test(times)) return [];
  const rows:BinCollection[]=[];
  const start=Date.parse(londonDateKey(now));
  for(let i=0;i<7;i++){
    const date=new Date(start+i*86400000).toISOString().slice(0,10);
    // No confirmed high street timetable for these holidays.
    if(date==='2026-12-25'||date==='2027-01-01') continue;
    for(const bin_type of ['general','recycling'] as const){
      rows.push({date,bin_type,frequency:'unknown',colour:bin_type==='general'?'black':'clear',
        dateSource:'estimate',notes:times});
    }
  }
  return rows;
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
      resultRecordCount: '100',
      returnGeometry: 'false',
      f: 'json',
    });

    const arcRes = await fetch(`${ARCGIS_URL}?${params}`, {
      headers: { 'User-Agent': BROWSER_UA, 'Accept': 'application/json' },
    }).catch(() => null);
    if (!arcRes || !arcRes.ok) return [];

    let arcData: ArcGISResponse;
    try { arcData = (await arcRes.json()) as ArcGISResponse; } catch { return []; }

    const streets = arcData.features?.map(f => f.attributes) ?? [];

    return towerChoices(streets,postcode);
  },

  // collectionUrl/parseCollections are unused — getCollections is overridden
  // below because Tower Hamlets has no per-address schedule API.
  collectionUrl: () => POSTCODES_IO,
  parseCollections: () => [],
});

export const towerHamletsAdapter: BinAdapter = {
  lookupAddresses: addressImpl.lookupAddresses,
  async getCollections(address){
    const choices=await addressImpl.lookupAddresses(address.postcode);
    const offer=choices.find(a=>a.uprn===address.uprn);
    return offer ? towerDates(offer) : [];
  },
};

export { GSS_CODE as TOWER_HAMLETS_GSS_CODE };
