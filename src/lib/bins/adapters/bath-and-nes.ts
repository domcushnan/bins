/**
 * Bath and North East Somerset Council bin day adapter.
 * GSS: E06000022
 *
 * Two public JSON endpoints on api.bathnes.gov.uk:
 *   1. /AddressesAPI/v2/search/{postcode}/20/true       → array of addresses
 *   2. /BinsAPI/v2/BartecFeaturesandSchedules/CollectionSummary/{uprn}
 *                                                       → array of collections
 */

import type { BinAddress, BinCollection } from '../types';
import { jsonApiAdapter } from '../factories/json-api';
import { collectionDateKey, londonDateKey } from '../collection-time';
import type {Container} from '../containers';

export const GSS_CODE = 'E06000022';

const API_ROOT = 'https://api.bathnes.gov.uk/webapi/api';

interface BanesAddress {
  uprn: number;
  full_Address: string;
  postcode: string;
}

interface BanesFeature {
  featureDisplayName: string;
}

interface BanesCollectionEntry {
  featureType: string;          // "Recycling" | "Residual" | "Garden" | "Food" | ...
  nextCollectionDate: string;   // "2026-05-15T00:00:00"
  week: string;                 // "Weekly" | "A" | "B"
  features?: BanesFeature[];
}

// BANES returns canonical enum strings — exact-match map is safest.
const FEATURE_TYPE_MAP: Record<string, BinCollection['bin_type']> = {
  recycling: 'recycling',
  residual: 'general',
  garden: 'garden',
  food: 'food',
  glass: 'glass',
  clinical: 'clinical',
};

// One Recycling entry may cover several communal bins, including food.
// Keep the council's descriptions, without guessing colours from materials.
export function bathCollections(json:unknown,now=new Date()):BinCollection[]{
  if(!Array.isArray(json))return [];
  const today=londonDateKey(now);
  const groups=new Map<string,BinCollection>();
  for(const entry of json as BanesCollectionEntry[]){
    const date=typeof entry?.nextCollectionDate==='string'?collectionDateKey(entry.nextCollectionDate):null;
    if(!date||date<today)continue;
    const type=entry.featureType?.toLowerCase().trim()??'';
    const service=Object.hasOwn(FEATURE_TYPE_MAP,type)?FEATURE_TYPE_MAP[type]:'other';
    const names=entry.features?.map(f=>f.featureDisplayName?.replace(/\s+/g,' ').trim()).filter(Boolean)??[];
    for(const name of names.length?names:['']){
      const detail=/^Recycling Bin for (.+?)(?: \(\d+L\))?$/i.exec(name)?.[1];
      const bin_type=service==='recycling' && detail?.toLowerCase()==='food'?'food':
        service==='recycling' && detail?.toLowerCase()==='glass'?'glass':service;
      const key=date+bin_type;
      const frequency=/^weekly$/i.test(entry.week)?'weekly':/^[AB]$/i.test(entry.week)?'fortnightly':'unknown';
      const row:BinCollection=groups.get(key)??{date,bin_type,frequency,colour:'unknown',dateSource:'council',standardContainers:[]};
      if(row.frequency!==frequency)row.frequency='unknown';
      const containers=row.standardContainers!;
      if(name && !row.notes?.split(' · ').includes(name)){
        row.notes=[row.notes,name].filter(Boolean).join(' · ');
        if(/\bbin\b/i.test(name)){
          const colour=/^black (?:rubbish )?bin\b/i.test(name)?'black':null;
          const item:Container={kind:'bin',colour,contents:detail??name};
          containers.push(item);
          row.colour=containers.length===1 && colour?colour:'unknown';
        }
      }
      groups.set(key,row);
    }
  }
  return [...groups.values()];
}

export const bathAndNesAdapter = jsonApiAdapter({
  gss_code: GSS_CODE,

  addressUrl: (postcode) =>
    `${API_ROOT}/AddressesAPI/v2/search/${encodeURIComponent(postcode.replace(/\s+/g, ''))}/20/true`,

  parseAddresses: (json, postcode): BinAddress[] => {
    if (!Array.isArray(json)) return [];
    return (json as BanesAddress[]).map(a => ({
      uprn: String(Math.round(a.uprn)),
      display: a.full_Address.trim(),
      postcode: a.postcode ?? postcode,
    }));
  },

  collectionUrl: (address) =>
    `${API_ROOT}/BinsAPI/v2/BartecFeaturesandSchedules/CollectionSummary/${encodeURIComponent(address.uprn)}`,

  parseCollections: json=>bathCollections(json),

  requestInit: {
    headers: { 'Accept': 'application/json', 'X-Requested-With': 'XMLHttpRequest' },
  },
});

export { GSS_CODE as BATH_AND_NES_GSS_CODE };
