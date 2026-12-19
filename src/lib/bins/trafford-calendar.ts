import type {BinCollection,BinSchedule} from './types';
import {londonDateKey} from './collection-time';

// https://altrincham.todaynews.co.uk/news/2026/12/14/christmas-bin-collections-2026-all-the-changes-to-collection-days-in-altrincham-and-trafford/
const moves: Record<string,Record<string,string>>={
  grey:{'2026-12-25':'2026-12-29','2027-01-01':'2027-01-03'},
  blue:{'2026-12-25':'2026-12-30','2027-01-01':'2027-01-03'},
};

// A shifted Friday may already be present in the provider response.
// Neither infer a replacement for black bins nor add missing green rounds.
// Two independently selected homes per Friday round showed these opposite
// sequences. Never manufacture dates from the letter. Only flag an exact
// opposite pattern, allowing other services and future editions to differ.
function oppositeRound(weekdays:BinCollection[],visits:BinCollection[]){
  const round=weekdays[0]?.traffordRound;
  if(!round || !weekdays.every(c=>c.traffordRound===round))return false;
  const pattern=visits.filter(c=>c.date>='2026-12-29' && c.date<='2027-01-08')
    .map(c=>c.date+'/'+c.colour).join(',');
  return (round==='FRI-A' && pattern==='2026-12-30/blue,2027-01-03/grey,2027-01-08/black') ||
    (round==='FRI-B' && pattern==='2026-12-29/grey,2027-01-03/blue,2027-01-08/grey');
}

export function traffordDates(weekdays:BinCollection[],visits:BinCollection[],now:Date){
  const weekday=(day:string)=>new Date(day+'T00:00:00Z').getUTCDay();
  const days=new Set(weekdays.map(row=>weekday(row.date)));
  if(days.size!==1 || !weekdays.every(row=>row.bin_type==='other'))return [];
  const today=londonDateKey(now);
  // The Friday feed can include an extra blue event on the green-only
  // replacement day. Quarantine it only when the two actual holiday
  // replacements and the returning Friday round are independently present.
  // FRI-A and FRI-B have opposite Christmas and New Year colours.
  // Match the whole window, including the first ordinary Friday. A mixed
  // sequence or any other off-round date must still fail validation.
  const window=new Set(visits.filter(c=>c.date>='2026-12-25' && c.date<='2027-01-08')
    .map(c=>c.date+'/'+c.colour));
  const extraBlue=days.has(5) && window.size===4 && window.has('2026-12-28/blue') && (
    (window.has('2026-12-29/grey') && window.has('2027-01-03/blue') && window.has('2027-01-08/grey')) ||
    (window.has('2026-12-30/blue') && window.has('2027-01-03/grey') && window.has('2027-01-08/black'))
  );
  const out=new Map<string,BinCollection>();
  for(const visit of visits){
    const {colour,date}=visit;
    if(extraBlue && date==='2026-12-28' && colour==='blue' && visit.bin_type==='recycling')continue;
    const replacements=moves[colour]??{};
    const moved=replacements[date];
    const alreadyMoved=days.has(5)&&Object.values(replacements).includes(date);
    if(!days.has(weekday(date))&&!alreadyMoved)return [];
    if(!moved && (date==='2026-12-25'||date==='2027-01-01'))return [];
    const actual=moved??date;
    if(actual<today)continue;
    out.set(actual+colour,{...visit,date:actual,dateSource:moved||alreadyMoved?'holiday':'calendar'});
  }
  return [...out.values()].sort((a,b)=>a.date.localeCompare(b.date));
}

export async function withTraffordCalendar(schedule:BinSchedule,requestedPostcode:string):Promise<BinSchedule>{
  const pc=schedule.postcode.toUpperCase().replace(/\s/g,'');
  if(schedule.gss_code!=='E08000009'||schedule.stale||!schedule.collections.length||
     !/^M\d{1,2}\d[A-Z]{2}$|^WA\d{1,2}\d[A-Z]{2}$/.test(pc)||
     pc!==requestedPostcode.toUpperCase().replace(/\s/g,''))return schedule;
  try{
    const {mapLookup}=await import('./uk-bin-day');
    const found=await mapLookup(schedule.uprn,pc.slice(0,-3)+' '+pc.slice(-3),'E08000009');
    if(!found)return schedule;
    const collections=traffordDates(schedule.collections,found.collections,new Date());
    if(!collections.length)return schedule;
    if(oppositeRound(schedule.collections,collections))return {...schedule,traffordRoundConflict:true};
    const round=schedule.collections[0].traffordRound;
    if(round && schedule.collections.every(c=>c.traffordRound===round)){
      for(const c of collections){
        if(c.date<='2027-03-31')c.traffordRound=round;
      }
    }
    const disputed=found.collections.some(c=>c.date==='2026-12-28' && c.colour==='blue') &&
      !collections.some(c=>c.date==='2026-12-28' && c.colour==='blue');
    return {...schedule,...found,collections,provider:'uk-bin-day',
      ...(disputed?{traffordBlueConflict:true as const}:{})};
  }catch{return schedule;}
}
