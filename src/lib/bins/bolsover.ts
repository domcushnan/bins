import type {BinAddress,BinCollection,BinSchedule} from './types';
import {londonDateKey} from './collection-time';

export type PrintedCalendars=Partial<Record<'A'|'B',BinCollection[]>>;
export type BolsoverSelection={shared:BinSchedule; printed:PrintedCalendars};

// Only the current response can supply an alternative. Recheck on refresh,
// after London midnight, or if the user picks a different property.
export function selectBolsoverCalendar(source:BolsoverSelection,home:BinAddress,
  zone:NonNullable<BinSchedule['bolsoverCalendar']>,now=new Date()):BinSchedule|null{
  const {shared,printed}=source;
  const today=londonDateKey(now);
  if(shared.gss_code!=='E07000033' || shared.bolsoverCalendar!=='shared' || shared.stale ||
     shared.uprn!==home.uprn || shared.postcode!==home.postcode || shared.address!==home.display ||
     !shared.retrieved_at || !(Date.parse(shared.expires_at)>now.getTime()) ||
     !(Date.parse(shared.retrieved_at)<=now.getTime()) ||
     londonDateKey(new Date(shared.retrieved_at))!==today || today>bolsoverSharedEnd ||
     !shared.collections.length || !matchesSharedVisits(shared.collections,today))return null;
  if(zone==='shared')return shared;
  const rows=printed[zone];
  if(!Array.isArray(rows)||!rows.length||rows.some(r=>r.date<today))return null;
  if(!shared.collections.every(c=>rows.some(r=>r.bin_type===c.bin_type && r.date===c.date && r.colour===c.colour)))return null;
  return {...shared,collections:rows,bolsoverCalendar:zone};
}


export const bolsoverSharedEnd='2026-12-31';
export const bolsoverChoiceEnd='2027-01-08';

// Calendars A and B, Christmas 2026. Columns are normal day, published replacement,
// normal day, published replacement, first and second ordinary January rounds.
// https://www.scrapmarket.uk/christmas-bin-collections/bolsover
// https://binday.org.uk/in/ng20
const weeks=[
  ['2026-12-22','2026-12-21','2026-12-29','2026-12-28','2027-01-05','2027-01-12'],
  ['2026-12-23','2026-12-22','2026-12-30','2026-12-29','2027-01-06','2027-01-13'],
  ['2026-12-24','2026-12-23','2026-12-31','2026-12-30','2027-01-07','2027-01-14'],
  ['2026-12-25','2026-12-24','2027-01-01','2026-12-31','2027-01-08','2027-01-15'],
];

function sharedVisits([,early,,moved]:string[],today:string):BinCollection[]{
  if(moved<today)return [];
  return [
    ...[early,moved].filter(date=>date>=today).map(date=>({
      date,bin_type:'food',colour:'brown',notes:'Food waste caddy',frequency:'unknown',dateSource:'holiday',
    } as const)),
    {date:moved,bin_type:'general',colour:'black',notes:'Black rubbish bin',frequency:'unknown',dateSource:'holiday'},
  ];
}

export function matchesSharedVisits(rows:BinCollection[],today:string){
  return weeks.some(week=>{
    const expected=sharedVisits(week,today);
    return rows.length===expected.length && expected.every(e=>rows.some(r=>
      r.date===e.date && r.bin_type===e.bin_type && r.colour===e.colour &&
      r.notes===e.notes && r.dateSource===e.dateSource));
  });
}

export function bolsoverVisits(rows:BinCollection[],today:string,zone?:unknown):BinCollection[]{
  // The feed can continue the ordinary green cycle through the winter pause.
  const active=rows.filter(r=>r.bin_type!=='garden'||r.date>='2027-03-01');
  // Both tables name the same caddies and one black bin. The second
  // January visit may be beyond the feed, so validate the weekday using
  // the black visit and the first January recycling visit. No letter inferred.
  if(zone==='shared'){
    if(today>bolsoverSharedEnd)return [];
    const relevant=active.filter(r=>r.date>='2026-12-21' && r.date<='2027-01-15');
    const has=(date:string,type:BinCollection['bin_type'])=>relevant.some(r=>r.date===date && r.bin_type===type);
    const matches=weeks.filter(([usual,early,next,moved,jan,following])=>{
      if(moved<today || !(has(next,'general')||has(moved,'general')) || !has(jan,'recycling'))return false;
      // The S44 feed can list BOTH colours on three consecutive ordinary
      // weekdays. This supports only the weekday, never which bin goes out.
      // Accept that pattern only with the fourth week's independent anchor,
      // no mixed weekdays and both colours on each remaining paired date.
      const paired=[usual,next,jan].filter(date=>date>=today);
      if(has(following,'recycling') && !has(following,'general') &&
        paired.every(date=>has(date,'general') && has(date,'recycling')) &&
        relevant.every(r=>paired.includes(r.date)||r.date===following))return true;
      return relevant.every(r=>{
        if(r.bin_type==='general')return [next,moved,jan,following].includes(r.date);
        if(r.bin_type==='recycling')return [usual,early,next,moved,jan].includes(r.date);
        return r.bin_type==='food' && [usual,early,next,moved,jan,following].includes(r.date);
      });
    });
    if(matches.length!==1)return [];
    return sharedVisits(matches[0],today);
  }
  if(today>bolsoverChoiceEnd || (today>='2027-01-05' && active.every(r=>r.date>'2027-01-08')))return active;
  if(zone!=='A' && zone!=='B')return [];
  // The same apparent bin sequence can occur in the north and south.
  // Use the resident's printed calendar, never infer A or B from colours.
  if(zone==='A'){
    const candidates=weeks.filter(([usual,early,next,moved,jan,following])=>{
      const dates=[usual,early,next,moved,jan,following];
      const relevant=active.filter(r=>r.date>='2026-12-21' && r.date<='2027-01-15');
      return relevant.every(r=>dates.includes(r.date)) &&
        relevant.some(r=>r.date===jan || r.date===following) &&
        relevant.some(r=>r.date===next || r.date===moved);
    });
    if(candidates.length!==1)return [];
    const [,early,,moved]=candidates[0];
    // The January colour sequence conflicts with the northern timetable.
    // Keep only the two explicit published holiday days and earlier visits.
    const holiday:BinCollection[]=[
      ...[early,moved].map(date=>({date,bin_type:'food',colour:'brown',notes:'Food waste caddy',frequency:'unknown',dateSource:'holiday'} as const)),
      {date:moved,bin_type:'general',colour:'black',notes:'Extra black bin',frequency:'unknown',dateSource:'holiday'},
      {date:moved,bin_type:'recycling',colour:'burgundy',notes:'Burgundy recycling bin',frequency:'unknown',dateSource:'holiday'},
    ];
    return [...active.filter(r=>r.date<'2026-12-21'),...holiday.filter(r=>r.date>=today)];
  }
  const has=(date:string,bin:string)=>active.some(r=>r.date===date && r.bin_type===bin);
  const matches=weeks.filter(([usual,early,next,moved,jan,following])=>
    has(jan,'recycling') && has(following,'general') &&
    (today>early || has(usual,'recycling') || has(early,'recycling')) &&
    (today>moved || has(next,'general') || has(moved,'general')));
  // A partial or incompatible sequence cannot identify a holiday round.
  if(matches.length!==1)return [];
  const [usual,early,next,moved,jan,following]=matches[0];
  const visits:BinCollection[]=[];
  for(const r of active){
    if(r.date<'2026-12-21'||r.date>'2027-01-15'){visits.push(r);continue;}
    const date=r.date===usual?early:r.date===next?moved:r.date;
    if(![early,moved,jan,following].includes(date))return [];
    if(r.bin_type==='recycling' && date!==early && date!==jan)return [];
    if(r.bin_type==='general' && date===early)return [];
    if(date>=today && !visits.some(v=>v.date===date && v.bin_type===r.bin_type))
      visits.push({...r,date,dateSource:date===early||date===moved?'holiday':r.dateSource});
  }
  for(const date of [early,moved]){
    if(date>=today && !visits.some(v=>v.date===date && v.bin_type==='food'))
      visits.push({date,bin_type:'food',colour:'brown',notes:'Food waste caddy',frequency:'unknown',dateSource:'holiday'});
  }
  if(jan>=today && !has(jan,'general'))
    visits.push({date:jan,bin_type:'general',colour:'black',notes:'Extra black bin',frequency:'unknown',dateSource:'holiday'});
  return visits.sort((a,b)=>a.date.localeCompare(b.date));
}
