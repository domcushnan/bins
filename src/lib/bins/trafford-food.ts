import type {BinCollection} from './types';
import {collectionDateKey} from './collection-time';

// Only for residents who confirm their green bin or street caddy follows
// the main weekly round. Never persist these reminders as provider visits.
// https://altrincham.todaynews.co.uk/news/2026/12/14/christmas-bin-collections-2026-all-the-changes-to-collection-days-in-altrincham-and-trafford/
export function traffordFood(rows:BinCollection[],today:string,kind:'bin'|'caddy'):BinCollection[]{
  if(rows.some(c=>c.bin_type==='food'||c.bin_type==='garden'))return [];
  const regular=rows.filter(c=>c.dateSource!=='holiday' && c.date>=today &&
    (c.bin_type==='general'||c.bin_type==='recycling'||c.bin_type==='other'));
  const dates=new Set(regular.map(c=>c.date));
  if(!dates.size || [...dates].some(d=>collectionDateKey(d)!==d))return [];
  const weekdays=new Set([...dates].map(d=>new Date(d+'T00:00Z').getUTCDay()));
  if(weekdays.size!==1 || weekdays.has(0)||weekdays.has(6))return [];
  const result:BinCollection[]=[];
  const add=(date:string,holiday=false)=>result.push({
    date,bin_type:'food',colour:'green',frequency:'unknown',dateSource:holiday?'holiday':'estimate',
    standardContainers:[{kind,colour:'green',contents:'Food waste'}],
    notes:(kind==='bin'?'Green bin':'Green food caddy')+' · Food reminder'+(holiday?'':' (estimated)'),
  });
  // The published Christmas move explicitly names green bins only.
  if(kind==='bin' && weekdays.has(5) && today<='2026-12-28' &&
    [...dates].some(d=>d<='2027-01-08'))add('2026-12-28',true);
  for(const date of dates){
    if(date==='2026-12-25'||(date>='2026-12-28'&&date<'2027-01-04'))continue;
    add(date);
  }
  return result.sort((a,b)=>a.date.localeCompare(b.date));
}
