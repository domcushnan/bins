import {load} from 'cheerio';
import {assertNotBlocked,normalisePostcode,parseUkDate,safeFetch} from '../parsing';
import {londonDateKey} from '../collection-time';
import type {BinAddress,BinCollection} from '../types';
import type {BinAdapter} from './base';

export const SWINDON_GSS_CODE='E06000030';
const checker='https://www.swindon.gov.uk/info/20122/rubbish_and_recycling_collection_days';
const locationService='https://maps.swindon.gov.uk/getdata.aspx';
const compact=(s:string)=>s.toUpperCase().replace(/\s/g,'');

// iShare is only an address finder. Its bulky and clinical rounds cannot
// establish household collection dates or enrolment in a specialist service.
async function lookupAddresses(raw:string){
  const postcode=normalisePostcode(raw);
  const params=new URLSearchParams({callback:'_sbc_'+Date.now(),type:'jsonp',service:'LocationSearch',
    RequestType:'LocationSearch',location:postcode,pagesize:'150',startnum:'1',mapsource:'mapsources/LocalInfoLookup'});
  const res=await safeFetch(locationService+'?'+params,{headers:{Referer:'https://www.swindon.gov.uk/'}});
  const text=await res?.text()??'';
  assertNotBlocked(res,text,'Swindon');
  if(!res?.ok) throw new Error('Swindon postcode lookup unavailable');
  const body=text.match(/^\s*[\w$]+\s*\(([\s\S]*)\)\s*;?\s*$/)?.[1]??text;
  const data=JSON.parse(body).data;
  if(!Array.isArray(data)) throw new Error('Unexpected Swindon response');
  const rows=new Map<string,BinAddress>();
  for(const row of data){
    if(!Array.isArray(row)) continue;
    const uprn=String(row[0]??'').trim();
    const display=String(row[2]??row[7]??'').replace(/<[^>]+>/g,'').trim();
    if(/^\d{5,12}$/.test(uprn) && compact(display).endsWith(compact(postcode))) rows.set(uprn,{uprn,display,postcode});
  }
  return [...rows.values()];
}

export function swindonDates(html:string,now=new Date()){
  const $=load(html);
  const today=londonDateKey(now);
  const dates=new Map<string,BinCollection>();
  $('.bin-collection-content').each((_,block)=>{
    const heading=$(block).find('.content-left h3').first().text().trim();
    const types=new Set<BinCollection['bin_type']>();
    if(/\b(rubbish|refuse)\b/i.test(heading)) types.add('general');
    if(/\brecycling\b/i.test(heading)) types.add('recycling');
    if(/\bfood\b/i.test(heading)) types.add('food');
    if(/^garden waste\b/i.test(heading)) types.add('garden');
    $(block).find('.nextCollectionDate,.collection-next .row span').each((_,el)=>{
      const raw=$(el).text().trim();
      if(!/^\w+day, \d{1,2} \w+ \d{4}$/.test(raw)) return;
      const date=parseUkDate(raw);
      if(!date || date<today || new Date(date).toUTCString().slice(0,3)!==raw.slice(0,3)) return;
      for(const bin_type of types) dates.set(date+bin_type,{date,bin_type,colour:'unknown',frequency:'unknown',dateSource:'council'});
    });
  });
  return [...dates.values()].sort((a,b)=>a.date.localeCompare(b.date));
}

export const swindonAdapter:BinAdapter={
  lookupAddresses,
  async getCollections({postcode,uprn}){
    if(!/^\d{5,12}$/.test(uprn)) return [];
    const choices=await lookupAddresses(postcode);
    if(!choices.some(a=>a.uprn===uprn)) return [];
    const params=new URLSearchParams({addressList:uprn,uprnSubmit:'Yes'});
    const response=await fetch(checker+'?'+params,{signal:AbortSignal.timeout(15000),redirect:'error'});
    const html=await response.text();
    assertNotBlocked(response,html,'Swindon');
    if(!response.ok) throw new Error('Swindon schedule unavailable');
    return swindonDates(html);
  },
};
