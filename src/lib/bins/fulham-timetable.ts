import {fulhamDate} from './fulham-holidays';
import {londonDateKey} from './collection-time';
import type {BinSchedule} from './types';

const compact=(pc:string)=>pc.toUpperCase().replace(/\s/g,'');
export function isFulhamPostcode(value:string,pc:string){
  return !!value && compact(value)===compact(pc);
}

// Verify both next services before offering any planning dates. The area
// lookup cannot identify an individual home or a garden subscription.
export function fulhamLater(home:BinSchedule,area:BinSchedule,now:Date){
  const today=londonDateKey(now);
  if(home.gss_code!=='E09000013'||area.gss_code!==home.gss_code||home.stale||area.stale||
     !home.uprn.startsWith('pm-')||!isFulhamPostcode(area.postcode,home.postcode)||
     !isFulhamPostcode(area.uprn,home.postcode)||home.collections.length!==2)return [];
  const rows=area.collections.filter(c=>c.date>=today && (c.bin_type==='general'||c.bin_type==='recycling'))
    .sort((a,b)=>a.date.localeCompare(b.date));
  if(rows.some(c=>c.dateSource!=='holiday' && c.dateSource!=='estimate'))return [];
  for(const type of ['general','recycling']){
    const next=home.collections.find(c=>c.bin_type===type);
    const series=rows.filter(c=>c.bin_type===type);
    if(!next || (next.dateSource!=='council' && next.dateSource!=='holiday') ||
       next.date!==series[0]?.date)return [];
    // Friday and Saturday can collapse onto the same holiday collection.
    // Don't treat that coincidence as proof of a shared future weekday.
    if(next.date==='2026-12-27'||next.date==='2027-01-02'){
      const usual=next.usualDate;
      if(!usual || fulhamDate(usual)!==next.date || series[0].usualDate!==usual)return [];
      const weekday=new Date(usual).getUTCDay();
      if(series.some(c=>new Date(c.usualDate??c.date).getUTCDay()!==weekday))return [];
    }
  }
  return rows.filter(c=>!home.collections.some(v=>v.date===c.date && v.bin_type===c.bin_type));
}
