import type {BinCollection} from './types';

export type UplandsWeek='green'|'pink';
// MY BIN.DAY house-number checks on 19 December. The ordinary Wednesday
// timetable resumes 4 January. These are listed bag weeks, not projections.
export const uplandsCalendar=[
  ['2027-01-06','green'],['2027-01-13','pink'],['2027-01-20','green'],
  ['2027-01-27','pink'],['2027-02-03','green'],['2027-02-10','pink'],
] as const;
export const lastBagDate=uplandsCalendar.at(-1)![0];
export const lastBlackDate=uplandsCalendar.filter(([,week])=>week==='green').at(-1)![0];

export function bagVisit(date:string,week:UplandsWeek,dateSource:'holiday'|'calendar'):BinCollection[]{
  const base={date,dateSource,frequency:'fortnightly' as const};
  return week==='green'?[
    {...base,bin_type:'general',colour:'black',notes:'Black bags · General waste'},
    {...base,bin_type:'recycling',colour:'green',notes:'Green bag · Paper and card'},
    {...base,bin_type:'recycling',colour:'green',notes:'Green bag · Metal, glass and foil'},
  ]:[{...base,bin_type:'recycling',colour:'pink',notes:'Pink bag · Plastics'}];
}

// The ward guide groups black bags with green week. The collection moves
// one day in the second week, but the order of weeks does not change.
// https://www.swansea.gov.uk/media/528/Refuse-and-recycling-guide-for-people-living-in-Castle-and-Uplands-wards/pdf/bmRefuse_and_recycling_guide_for_people_living_in_Castle_and_Uplands_wards.pdf
export function uplandsBags(rows:BinCollection[],week?:UplandsWeek):BinCollection[]{
  if(!week)return [];
  const bags:BinCollection[]=[];
  for(const {date,bin_type} of rows){
    if(bin_type!=='food'||(date!=='2026-12-23' && date!=='2026-12-31'))continue;
    const green=(week==='green')===(date==='2026-12-23');
    bags.push(...bagVisit(date,green?'green':'pink','holiday'));
  }
  return bags;
}
