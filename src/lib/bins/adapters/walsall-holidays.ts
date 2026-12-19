import {londonDateKey} from '../collection-time';
import type {BinCollection} from '../types';
import {printedOptions} from './printed-options';

// https://go.walsall.gov.uk/bins/christmas-waste-collections
// Friday collections only. The third column explicitly dates the return visit.
const rounds=[
  ['25 December','2026-12-19','2027-01-08'],
  ['1 January','2027-01-02','2027-01-15'],
];
export function walsallOptions(postcode:string,now=new Date()){
  const today=londonDateKey(now);
  return rounds.map(([usual,shifted,regular])=>{
    const collections:BinCollection[]=[];
    for(const date of [shifted,regular]){
      if(date<today)continue;
      const dateSource:BinCollection['dateSource']=date===shifted?'holiday':'calendar';
      const common={date,dateSource,frequency:'unknown' as const};
      collections.push({...common,bin_type:'general',colour:'grey',notes:date==='2027-01-08'?'Grey rubbish bin · Up to 2 extra rubbish bags':
          date==='2027-01-02'?'Grey rubbish bin · 1 extra rubbish bag allowed':'Grey rubbish bin'},
        {...common,bin_type:'recycling',colour:'green',notes:'Green recycling bin'});
    }
    const display='Normally due Friday '+usual;
    const uprn='wal26-'+postcode.toUpperCase().replace(/\s/g,'')+'-'+shifted;
    return {choice:{display,postcode,uprn},address:display,collections};
  }).filter(r=>r.collections.length);
}
export const walsallHolidays=printedOptions(walsallOptions);
