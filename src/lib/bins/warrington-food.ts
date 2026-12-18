import type {BinCollection} from './types';

// https://www.warrington.gov.uk/christmas and 2026/27 bin calendars.
// Keys are actual collection dates. Values are the normal Tuesday–Friday
// weekdays for the routes moved at Christmas and New Year.
const moved:Record<string,number>={
  '2026-12-21':2,'2026-12-22':3,'2026-12-23':4,'2026-12-24':5,'2027-01-02':5,
};

// Food is collected weekly on the black bin day. Only use dated household
// visits when both streams independently identify the same weekday.
export function warringtonFood(events:BinCollection[]):BinCollection[]{
  if(events.some(e=>e.bin_type==='food'))return [];
  const visits=events.filter(e=>e.bin_type==='general'||e.bin_type==='recycling');
  const black=new Set(visits.filter(e=>e.bin_type==='general').map(e=>e.date));
  const blue=new Set(visits.filter(e=>e.bin_type==='recycling').map(e=>e.date));
  if(black.size<2 || blue.size<2 || [...black].some(d=>blue.has(d)))return [];
  const dates=[...black,...blue];
  const normal=new Set(dates.map(d=>moved[d]??new Date(d).getUTCDay()));
  if(normal.size!==1 || dates.some(d=>d==='2026-12-25'||d==='2027-01-01'))return [];
  const [weekday]=normal;
  if(weekday<2||weekday>5)return [];
  return dates.map(date=>({date,bin_type:'food',frequency:'weekly',colour:'unknown',
    dateSource:'calendar',notes:'Food waste (council timetable)'}));
}
