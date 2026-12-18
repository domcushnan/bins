import type {BinCollection} from './types';

export type UplandsWeek='green'|'pink';
// The ward guide groups black bags with green week. The collection moves
// one day in the second week, but the order of weeks does not change.
// https://www.swansea.gov.uk/media/528/Refuse-and-recycling-guide-for-people-living-in-Castle-and-Uplands-wards/pdf/bmRefuse_and_recycling_guide_for_people_living_in_Castle_and_Uplands_wards.pdf
export function uplandsBags(rows:BinCollection[],week?:UplandsWeek):BinCollection[]{
  if(!week)return [];
  const bags:BinCollection[]=[];
  for(const {date,bin_type} of rows){
    if(bin_type!=='food'||(date!=='2026-12-23' && date!=='2026-12-31'))continue;
    const base={date,dateSource:'holiday' as const,frequency:'fortnightly' as const};
    if((week==='green')===(date==='2026-12-23')){
      bags.push({...base,bin_type:'general',colour:'black',notes:'Black bags · General waste'},
        {...base,bin_type:'recycling',colour:'green',notes:'Green bag · Paper and card'},
        {...base,bin_type:'recycling',colour:'green',notes:'Green bag · Metal, glass and foil'});
    }else{
      bags.push({...base,bin_type:'recycling',colour:'pink',notes:'Pink bag · Plastics'});
    }
  }
  return bags;
}
