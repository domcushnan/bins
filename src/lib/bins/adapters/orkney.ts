import {assertNotBlocked,normalisePostcode} from '../parsing';
import {collectionDateKey,londonDateKey} from '../collection-time';
import type {BinAddress,BinCollection} from '../types';
import type {BinAdapter} from './base';

export const GSS_CODE='S12000023';
const base='https://www.orkney.gov.uk/actions/_orkney/';

async function request(path:string,params:Record<string,string>){
  const response=await fetch(base+path+'?'+new URLSearchParams(params),{
    signal:AbortSignal.timeout(15000),redirect:'error',
  });
  const text=await response.text();
  assertNotBlocked(response,text,'Orkney');
  if(!response.ok) throw new Error('Orkney lookup unavailable');
  const data=JSON.parse(text);
  if(data?.success!==true) throw new Error('Unexpected Orkney response');
  return data;
}

// The search also accepts partial addresses. Keep only exact postcode matches.
// These are council address IDs, not verified UPRNs.
export function orkneyChoices(rows:unknown,postcode:string){
  if(!Array.isArray(rows)) throw new Error('Unexpected Orkney address list');
  const choices=new Map<string,BinAddress>();
  for(const row of rows){
    if(typeof row?.postcode!=='string'||normalisePostcode(row.postcode)!==postcode) continue;
    const id=String(row.addressId??'');
    if(!/^\d{1,12}$/.test(id)||typeof row.address!=='string'||!row.address.trim()) continue;
    const uprn='ork-'+id;
    choices.set(uprn,{uprn,display:row.address.trim(),postcode});
  }
  return [...choices.values()];
}

async function lookupAddresses(raw:string){
  const postcode=normalisePostcode(raw);
  const data=await request('address/search',{q:postcode});
  return orkneyChoices(data.addresses,postcode);
}

export function orkneyDates(area:Record<string,unknown>,now=new Date()){
  const today=londonDateKey(now);
  const dates=new Map<string,BinCollection>();
  const streams=[
    ['general_waste','general','General waste'],
    ['glass_and_plastic','recycling','Glass & Plastic'],
    ['paper_and_metal','recycling','Paper & Metal'],
  ] as const;
  for(const [key,bin_type,notes] of streams){
    const events=area?.[key];
    if(!Array.isArray(events)) continue;
    for(const event of events){
      const date=event?.date;
      if(typeof date!=='string'||collectionDateKey(date)!==date||date<today) continue;
      dates.set(key+date,{date,bin_type,notes,colour:'unknown',frequency:'unknown',dateSource:'council'});
    }
  }
  return [...dates.values()].sort((a,b)=>a.date.localeCompare(b.date));
}

export const orkneyAdapter:BinAdapter={
  lookupAddresses,
  async getCollections({uprn,postcode}){
    if(!/^ork-\d{1,12}$/.test(uprn)) return [];
    const offered=await lookupAddresses(postcode);
    if(!offered.some(a=>a.uprn===uprn)) return [];
    const data=await request('bin-collection/lookup-address',{addressId:uprn.slice(4)});
    if(orkneyChoices([data.address],normalisePostcode(postcode))[0]?.uprn!==uprn) return [];
    return orkneyDates(data.binCollectionArea);
  },
};
