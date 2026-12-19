import {londonDateKey} from '../collection-time';
import type {BinCollection} from '../types';
import {printedOptions} from './printed-options';

// https://go.walsall.gov.uk/bins/christmas-waste-collections
// https://go.walsall.gov.uk/newsroom/walsall-waste-and-recycling-information-2026-christmas-and-new-year-season
// Only Fridays move. The return Fridays are printed dates, not 14 days
// after the replacement Saturdays. Keep both existing Friday identifiers.
const fridays:Record<string,string[]>={
  '2026-12-11':['2026-12-19','2027-01-08'],
  '2026-12-18':['2027-01-02','2027-01-15'],
};
const dayLabel=new Intl.DateTimeFormat('en-GB',{weekday:'long',day:'numeric',month:'long',timeZone:'UTC'});
export function walsallOptions(postcode:string,now=new Date()){
  const today=londonDateKey(now);
  if(today<'2026-12-19'||today>'2027-01-15')return [];
  const choices=[];
  for(const day of [7,8,9,10,11,14,15,16,17,18]){
    const anchor=new Date(Date.UTC(2026,11,day));
    const previous=anchor.toISOString().slice(0,10);
    const published=fridays[previous];
    const dates=published??[14,28].map(delta=>new Date(Date.UTC(2026,11,day+delta)).toISOString().slice(0,10));
    const collections:BinCollection[]=[];
    for(const date of dates){
      if(date<today)continue;
      const dateSource:BinCollection['dateSource']=!published?'estimate':date===published[0]?'holiday':'calendar';
      const common={date,dateSource,frequency:'fortnightly' as const};
      const suffix=published?'':' (estimated)';
      collections.push({...common,bin_type:'general',colour:'grey',notes:date==='2027-01-08'?'Grey rubbish bin · Up to 2 extra rubbish bags':
          date==='2027-01-02'?'Grey rubbish bin · 1 extra rubbish bag allowed':'Grey rubbish bin'+suffix},
        {...common,bin_type:'recycling',colour:'green',notes:'Green recycling bin'+suffix});
    }
    if(!collections.length)continue;
    const display=dayLabel.format(anchor)+(published?' · Next due '+(day===11?'25 December':'1 January')+' before changes':'');
    const uprn='wal26-'+postcode.toUpperCase().replace(/\s/g,'')+'-'+(published?published[0]:'regular-'+previous);
    const usualWeekday=dayLabel.format(anchor).split(' ')[0];
    const weekdayPreview=collections.map(({date,colour,bin_type,dateSource})=>({date,colour,bin_type,dateSource}));
    choices.push({choice:{display,postcode,uprn,usualWeekday,weekdayPreview},address:'Previous round · '+dayLabel.format(anchor),collections});
  }
  return choices;
}
export const walsallHolidays=printedOptions(walsallOptions);
