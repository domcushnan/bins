import type {BinAdapter} from './base';
import type {BinCollection} from '../types';
import {normalisePostcode,parseUkDate,safeFetch,assertNotBlocked} from '../parsing';
import {londonToday} from './_devon-address-finder';

interface Service {
  serviceName:string;
  serviceSchedules:{currentScheduledDate?:string;completedDate?:string;coreStateName?:string;state?:string}[];
}
interface Property {name:string; postcode:string; id:string; uprn:string}

async function post<T>(action:'getPropertySearch'|'getCollectionDays',fields:Record<string,string>):Promise<T>{
  const response=await safeFetch('https://portal.waste.dover.gov.uk/api/'+action,{
    method:'POST',headers:{'Content-Type':'application/json'},tag:'dover',
    body:JSON.stringify({councilId:'39',...fields}),
  });
  assertNotBlocked(response,null,'Dover');
  if(!response?.ok) throw new Error('Dover lookup failed');
  const result=await response.json();
  if(result.statusCode!==200) throw new Error('Dover lookup unavailable');
  return result;
}

export function doverDates(services:Service[],now=new Date()){
  const rows=new Map<string,BinCollection>();
  const today=londonToday(now);
  for(const {serviceName,serviceSchedules} of services){
    const bin_type=/^Refuse/i.test(serviceName)?'general':
      /^Food/i.test(serviceName)?'food':
      /^(Recycling|Paper\/Card)/i.test(serviceName)?'recycling':
      /^Garden Waste Collection/i.test(serviceName)?'garden':null;
    if(!bin_type) continue;
    for(const s of serviceSchedules??[]){
      if(s.completedDate || /complete|cancel|last collection|missed/i.test([s.coreStateName,s.state].join(' '))) continue;
      const date=parseUkDate(s.currentScheduledDate||'',now);
      if(!date || date<today) continue;
      rows.set(date+serviceName,{date,bin_type,notes:serviceName,frequency:'unknown',colour:'unknown'});
    }
  }
  return [...rows.values()].sort((a,b)=>a.date.localeCompare(b.date));
}

async function options(raw:string){
  const postcode=normalisePostcode(raw);
  const {data}=await post<{data:Property[]}>('getPropertySearch',{searchQuery:postcode});
  return data.filter(p=>p.name && /^\d+$/.test(p.id) && /^\d{5,12}$/.test(p.uprn) &&
    normalisePostcode(p.postcode).replace(' ','')===postcode.replace(' ','')).map(p=>({
      pointId:String(p.id),address:{postcode,display:p.name.trim(),uprn:String(p.uprn)},
    }));
}
async function lookupSelection(pc:string,id:string){
  const offered=(await options(pc)).find(p=>p.address.uprn===id);
  if(!offered) return null;
  const {activeServices}=await post<{activeServices:Service[]}>('getCollectionDays',{
    pointId:offered.pointId,pointType:'PointAddress',
  });
  return {address:offered.address.display,collections:doverDates(activeServices)};
}
export const doverAdapter:BinAdapter={
  lookupSelection,
  async lookupAddresses(pc){return (await options(pc)).map(p=>p.address);},
  async getCollections(a){return (await lookupSelection(a.postcode,a.uprn))?.collections??[];},
};
