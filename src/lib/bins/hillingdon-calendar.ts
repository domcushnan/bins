import type {BinCollection,BinSchedule} from './types';
import {londonDateKey} from './collection-time';

// Keep the council's normal timetable intact if any service differs, including
// a missing garden round. Never extend a provider date using a recurrence.
export function matchHillingdonDates(rows:BinCollection[],visits:BinCollection[],now:Date){
  const today=londonDateKey(now);
  const next=new Map<string,string>();
  for(const row of rows){
    const previous=next.get(row.bin_type);
    if(row.date>=today && (!previous || row.date<previous))next.set(row.bin_type,row.date);
  }
  if(!next.size || visits.length!==next.size ||
     new Set(visits.map(v=>v.bin_type)).size!==next.size ||
     visits.some(v=>next.get(v.bin_type)!==v.date || v.dateSource!=='council'))return null;
  return rows.map(row=>next.get(row.bin_type)===row.date
    ? {...row,dateSource:'calendar' as const} : row);
}

export function hillingdonSchedule(rows:BinCollection[],visits:BinCollection[],now:Date){
  const matched=matchHillingdonDates(rows,visits,now);
  if(!matched)return null;
  const collections=matched.filter(row=>row.dateSource==='calendar');
  if(collections.length!==visits.length)return null;
  const laterTimetable=matched.filter(row=>row.dateSource!=='calendar' && row.date>=londonDateKey(now));
  return {collections,laterTimetable};
}

export async function withHillingdonDates(schedule:BinSchedule,postcode:string):Promise<BinSchedule>{
  if(schedule.gss_code!=='E09000017'||schedule.stale||schedule.postcode!==postcode||
     !/^\d{5,12}$/.test(schedule.uprn))return schedule;
  try{
    const {readCachedAddresses}=await import('./address-cache');
    const offered=await readCachedAddresses(postcode,schedule.gss_code);
    if(!offered?.some(a=>a.postcode===postcode && a.uprn===schedule.uprn && a.display===schedule.address))return schedule;
    const {mapLookup}=await import('./uk-bin-day');
    const result=await mapLookup(schedule.uprn,postcode,'E09000017');
    if(!result)return schedule;
    const checked=hillingdonSchedule(schedule.collections,result.collections,new Date());
    if(!checked)return schedule;
    return {...schedule,...checked,provider:'uk-bin-day',
      cached_at:[schedule.cached_at,result.cached_at].sort()[0],
      expires_at:[schedule.expires_at,result.expires_at].sort()[0]};
  }catch{return schedule;}
}
