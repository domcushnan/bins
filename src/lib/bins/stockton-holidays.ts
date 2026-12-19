import type {BinCollection} from './types';

// https://www.stockton.gov.uk/festive-hours
// Both Friday rounds move to Monday. Tuesday to Thursday remain unchanged.
export function stocktonDate(date:string) {
  if(date==='2026-12-25')return '2026-12-28';
  if(date==='2027-01-01')return '2027-01-04';
  return date;
}

// The council publishes two weeks. Only residents can identify which
// of their normal weeks includes fortnightly general waste.
export const stocktonWeeks=[
  {day:'Tuesday',usual:['2026-12-22','2026-12-29']},
  {day:'Wednesday',usual:['2026-12-23','2026-12-30']},
  {day:'Thursday',usual:['2026-12-24','2026-12-31']},
  {day:'Friday',usual:['2026-12-25','2027-01-01']},
];

// All three services have weekly food, including the general waste week
// on alternating farm rounds. Only pair an actual listed festive date.
// https://www.stockton.gov.uk/article/1390/Bin-collection-days-and-garden-waste
export function stocktonCaddyDates(visits:BinCollection[]){
  const dates=new Set(visits.filter(c=>c.bin_type==='general'||c.bin_type==='recycling').map(c=>c.date));
  return stocktonWeeks.some(w=>{
    const published=w.usual.map(stocktonDate);
    return [...dates].every(date=>published.includes(date));
  }) ? dates : new Set<string>();
}

export function stocktonTimetable(day:string,green:string,today:string){
  const week=stocktonWeeks.find(w=>w.day===day);
  if(!week)return [];
  return week.usual.map(usual=>({usual,date:stocktonDate(usual),general:green===usual}))
    .filter(row=>row.date>=today);
}

// Conditional on the standard weekly service. Do not create a new
// household event or infer an alternating green bin collection.
export function stocktonNextWeek(visits:BinCollection[],today:string){
  const recycling=visits.filter(c=>c.bin_type==='recycling');
  if(recycling.length!==1)return null;
  const first=recycling[0];
  if(first.date<today || (first.dateSource!=='council' && first.dateSource!=='holiday'))return null;
  const week=stocktonWeeks.find(w=>stocktonDate(w.usual[0])===first.date);
  if(!week)return null;
  const usual=week.usual[1];
  const date=stocktonDate(usual);
  // The green bin may already have a caddy reminder. The service
  // picker still distinguishes standard recycling from a farm week.
  const later=visits.filter(c=>c.date!==first.date);
  if(later.length){
    const waste=later.find(c=>c.date===date && c.bin_type==='general' &&
      (c.dateSource==='holiday'||c.dateSource==='council'));
    if(!waste)return null;
    const isCaddy=(c:BinCollection)=>c.date===date && c.bin_type==='food' &&
      c.dateSource==='calendar' && c.notes==='Food caddy (reminder)';
    if(later.some(c=>c!==waste && !isCaddy(c)))return null;
  }
  return {date,usual};
}

// https://www.stockton.gov.uk/article/1390/Bin-collection-days-and-garden-waste
// https://www.stockton.gov.uk/article/19652/Be-Bin-Ready-for-April-Here-s-everything-you-need-to-know-about-the-coming-changes-to-Waste-and-Recycling-Services
// A resident selects the service. Neither postcode nor a short feed identifies it.
export type StocktonService='standard'|'farm'|'alley';
export function stocktonServices(day:string,green:string,today:string,service:StocktonService){
  const week=stocktonWeeks.find(w=>w.day===day);
  const paired=week?.usual.includes(green);
  return stocktonTimetable(day,green,today).map(row=>({
    ...row,
    general:service==='alley'||row.general,
    recycling:service!=='farm'||(paired && !row.general),
  }));
}
