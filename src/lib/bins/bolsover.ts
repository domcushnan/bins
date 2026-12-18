import type {BinCollection} from './types';

// Calendar B, Christmas 2026. Columns are normal day, published replacement,
// normal day, published replacement, first and second ordinary January rounds.
// https://www.scrapmarket.uk/christmas-bin-collections/bolsover
// https://binday.org.uk/in/ng20
const weeks=[
  ['2026-12-22','2026-12-21','2026-12-29','2026-12-28','2027-01-05','2027-01-12'],
  ['2026-12-23','2026-12-22','2026-12-30','2026-12-29','2027-01-06','2027-01-13'],
  ['2026-12-24','2026-12-23','2026-12-31','2026-12-30','2027-01-07','2027-01-14'],
  ['2026-12-25','2026-12-24','2027-01-01','2026-12-31','2027-01-08','2027-01-15'],
];

export function bolsoverVisits(rows:BinCollection[],today:string):BinCollection[]{
  // The feed can continue the ordinary green cycle through the winter pause.
  const active=rows.filter(r=>r.bin_type!=='garden'||r.date>='2027-03-01');
  if(today>'2027-01-08' || (today>='2027-01-05' && active.every(r=>r.date>'2027-01-08')))return active;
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
