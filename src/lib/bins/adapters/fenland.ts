// Fenland Bins (Imactivate). PremiseID is private to this service, not a UPRN.
// https://www.fenland.gov.uk/article/19025/Accessing-Council-services-over-Christmas-and-New-Year
import {z} from 'zod';
import {collectionDateKey,londonDateKey} from '../collection-time';
import {checkRateLimit} from '../rate-limit';
import type {BinCollection} from '../types';
import type {BinAdapter} from './base';

const premise=z.union([z.number().int(),z.string()]).transform(String).pipe(z.string().regex(/^[1-9]\d{0,11}$/));
const key={LocalAuthority:z.literal('Fenland'),PremiseID:premise};
const line=z.string().trim().max(120).nullish();
const options=z.array(z.object({...key,Postcode:z.string(),Address1:line,Address2:line,Street:line,Locality:line,Town:line}));
const visits=z.array(z.object({...key,CollectionDate:z.string(),BinType:z.enum(['WASTE','RECYCLING','FOOD CADDY','GARDEN'])}));
const services:Record<string,[BinCollection['bin_type'],string,string]>={
  WASTE:['general','green','Green bin (general waste)'],
  RECYCLING:['recycling','blue','Blue bin (recycling)'],
  'FOOD CADDY':['food','unknown','Food caddy'],
  GARDEN:['garden','brown','Brown bin (subscribers only)'],
};

let resume=0;
async function read(path:'getaddress'|'getcollections',value:string){
  if(Date.now()<resume || !checkRateLimit('fenland-bins',24,60000).allowed)throw new Error('Fenland busy');
  const url=new URL('https://bins.azurewebsites.net/api/'+path);
  url.searchParams.set(path==='getaddress'?'postcode':'premisesid',value);
  url.searchParams.set('localauthority','Fenland');
  const res=await fetch(url,{cache:'no-store',redirect:'error',signal:AbortSignal.timeout(14000)});
  if(!res.ok){
    const hint=res.headers.get('retry-after');
    const until=hint && /^\d+$/.test(hint)?Date.now()+Number(hint)*1000:Date.parse(hint??'');
    if(hint||[401,403,429,503].includes(res.status))resume=Math.max(resume,until||0,Date.now()+60000);
    throw new Error('Fenland unavailable');
  }
  return res.json();
}

export function fenlandChoices(raw:unknown,postcode:string){
  const compact=(s:string)=>s.replace(/\s/g,'').toUpperCase();
  const rows=options.parse(raw).filter(o=>compact(o.Postcode)===compact(postcode));
  const homes=rows.flatMap(o=>{
    const building=[o.Address1,o.Address2].filter(Boolean).join(', ');
    if(!building || !o.Street)return [];
    const display=[[building,o.Street].join(' '),o.Locality,o.Town,postcode].filter(Boolean).join(', ');
    return [{uprn:'fen-'+o.PremiseID,display,postcode}];
  });
  // Omit ambiguous entries rather than picking one of two properties.
  const unique=new Map(homes.map(h=>[h.uprn+'|'+h.display,h]));
  const names=new Set<string>(),ids=new Set<string>(),duplicate=new Set<string>();
  for(const h of unique.values()){
    if(names.has(h.display))duplicate.add(h.display);
    if(ids.has(h.uprn))duplicate.add(h.uprn);
    names.add(h.display);ids.add(h.uprn);
  }
  return [...unique.values()].filter(h=>!duplicate.has(h.uprn)&&!duplicate.has(h.display));
}

export function fenlandDates(raw:unknown,id:string,now=new Date()){
  const today=londonDateKey(now);
  const out=new Map<string,BinCollection>();
  for(const v of visits.parse(raw)){
    const date=v.CollectionDate;
    if(v.PremiseID!==id || collectionDateKey(date)!==date)throw new Error('Unexpected Fenland calendar');
    if(date<today)continue;
    const [bin_type,colour,notes]=services[v.BinType];
    out.set(date+bin_type,{date,bin_type,colour,notes,frequency:'unknown',dateSource:'council'});
  }
  return [...out.values()].sort((a,b)=>a.date.localeCompare(b.date));
}

export const fenlandAdapter:BinAdapter={
  async lookupAddresses(postcode){
    return fenlandChoices(await read('getaddress',postcode),postcode);
  },
  async getCollections({uprn}){
    // jointSchedule checks the selected ID against this postcode's offers.
    if(!/^fen-[1-9]\d{0,11}$/.test(uprn))return [];
    const id=uprn.slice(4);
    return fenlandDates(await read('getcollections',id),id);
  },
};
