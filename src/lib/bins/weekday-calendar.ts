import type {BinCollection,BinSchedule} from './types';
import {londonDateKey} from './collection-time';

import {weekdayCalendar,type WeekdayCode} from './weekday-codes';

// Never display a new date just because it appears in the other feed.
// Only replace estimates if the full service sequences match over the
// displayed period. Preserve council holiday changes and cancellations.
export function matchWeekdays(code:WeekdayCode,rows:BinCollection[],visits:BinCollection[],now:Date){
  const today=londonDateKey(now);
  const protectedDay=(d:string)=>code==='E09000019'?d>='2026-12-24' && d<='2027-01-17':
    code==='E09000023' && d>='2026-12-19' && d<='2027-01-02';
  const usable=(x:BinCollection)=>x.date>=today && !protectedDay(x.date);
  const key=(v:BinCollection)=>v.bin_type+'/'+v.date;
  const projected=rows.filter(r=>usable(r)&&r.dateSource==='estimate');
  if(!projected.length)return null;
  const types=new Set(projected.map(r=>r.bin_type));
  for(const type of types){
    const usual=rows.filter(r=>usable(r)&&r.bin_type===type);
    const last=usual.map(r=>r.date).sort().at(-1)!;
    const expected=new Set(usual.map(key));
    const offered=visits.filter(r=>usable(r)&&r.bin_type===type&&r.date<=last);
    if(usual.length!==expected.size || offered.length!==expected.size ||
      offered.some(v=>v.dateSource!=='council'||!expected.delete(key(v))))return null;
  }
  return rows.map(r=>usable(r)&&r.dateSource==='estimate'?{...r,dateSource:'calendar' as const}:r);
}

export async function withWeekdayCalendar(schedule:BinSchedule,postcode:string){
  const {gss_code:code,uprn}=schedule;
  if(!weekdayCalendar(code)||schedule.stale||schedule.postcode!==postcode||
    !/^\d{5,12}$/.test(uprn)||!schedule.collections.some(c=>c.dateSource==='estimate'))return schedule;
  try{
    const {readCachedAddresses}=await import('./address-cache');
    const homes=await readCachedAddresses(postcode,code);
    if(!homes?.some(h=>h.uprn===uprn&&h.postcode===postcode&&h.display===schedule.address))return schedule;
    const {mapLookup}=await import('./uk-bin-day');
    const data=await mapLookup(uprn,postcode,code);
    if(!data)return schedule;
    const collections=matchWeekdays(code,schedule.collections,data.collections,new Date());
    if(!collections)return schedule;
    return {...schedule,collections,provider:'uk-bin-day' as const,
      cached_at:[schedule.cached_at,data.cached_at].sort()[0],
      expires_at:[schedule.expires_at,data.expires_at].sort()[0]};
  }catch{return schedule;}
}
