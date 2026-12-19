// https://new.fylde.gov.uk/fylde-residents-reminded-of-christmas-and-new-year-bin-collection-changes/
// Include the four unchanged visits explicitly. Dates outside these rows are
// never presented as published just because they fit the normal cycle.
export const fyldeWeekdays=['Monday','Tuesday','Wednesday','Thursday','Friday'];
const timetable=new Map([
  ['2026-12-21','2026-12-19'],['2026-12-22','2026-12-21'],['2026-12-23','2026-12-22'],
  ['2026-12-24','2026-12-23'],['2026-12-25','2026-12-24'],
  ['2026-12-28','2026-12-28'],['2026-12-29','2026-12-29'],['2026-12-30','2026-12-30'],
  ['2026-12-31','2026-12-31'],['2027-01-01','2027-01-02'],
]);

export function fyldeCollectionDay(normal:string){
  return timetable.get(normal)??normal;
}

export function fyldePublishedDates(weekday:string,today:string){
  const day=fyldeWeekdays.indexOf(weekday);
  if(day<0)return [];
  return Array.from(timetable,([normal,date])=>({normal,date}))
    .filter(row=>new Date(row.normal).getUTCDay()===day+1 && row.date>=today);
}
