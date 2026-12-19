import type {BinCollection} from './types';

// https://britbrief.co.uk/environment/recycling/north-east-bin-collection-changes-for-christmas-and-new-year.html
// No replacement reported for Monday 28 December. Never infer it from Tuesday.
export const gatesheadWeeks=[
  {day:'Monday',ordinary:['2026-12-21','2026-12-28'],actual:['2026-12-21',null]},
  {day:'Tuesday',ordinary:['2026-12-22','2026-12-29'],actual:['2026-12-22','2026-12-29']},
  {day:'Wednesday',ordinary:['2026-12-23','2026-12-30'],actual:['2026-12-23','2026-12-30']},
  {day:'Thursday',ordinary:['2026-12-24','2026-12-31'],actual:['2026-12-24','2026-12-31']},
  {day:'Friday',ordinary:['2026-12-25','2027-01-01'],actual:['2026-12-27','2027-01-02']},
];
export function gatesheadDates(day:string,first:string,today:string){
  const week=gatesheadWeeks.find(w=>w.day===day);
  if(!week || (first!=='general' && first!=='recycling'))return [];
  return week.actual.flatMap((date,i)=>date && date>=today ? [{
    date,usual:week.ordinary[i],recycling:(first==='recycling')===(i===0),
  }]:[]);
}

// Apply the published timetable before removing past dates. Prefer an
// explicit provider visit if the response lists both dates for one bin.
export function gatesheadVisits(rows:BinCollection[]):BinCollection[]{
  const visits=new Map<string,BinCollection>();
  for(const row of rows){
    const week=gatesheadWeeks.find(w=>w.ordinary.includes(row.date));
    const date=week?week.actual[week.ordinary.indexOf(row.date)]:row.date;
    if(!date)continue;
    const key=date+'/'+row.bin_type;
    if(date===row.date)visits.set(key,row);
    else if(!visits.has(key))visits.set(key,{...row,date,dateSource:'holiday'});
  }
  return [...visits.values()].sort((a,b)=>a.date.localeCompare(b.date));
}
