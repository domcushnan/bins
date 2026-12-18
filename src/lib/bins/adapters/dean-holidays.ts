import {londonDateKey} from '../collection-time';
import type {BinCollection} from '../types';
import type {BinAdapter} from './base';

// https://fdean.gov.uk/binday November 2026 revision. Both Friday recycling
// rounds land on the same Saturday. No separate food dates were given.
// https://www.fdean.gov.uk/media/42yin2pg/waste-and-recycling-policy-2026.pdf
const timetable=[
  ['Monday','2026-12-21','2026-12-28','2026-12-21','2026-12-28'],
  ['Tuesday','2026-12-22','2026-12-29','2026-12-22','2026-12-29'],
  ['Wednesday','2026-12-23','2026-12-30','2026-12-23','2026-12-30'],
  ['Thursday','2026-12-24','2026-12-31','2026-12-24','2026-12-31'],
  ['Friday','2026-12-25','2027-01-01','2026-12-28','2027-01-02'],
];
export const deanEnd='2027-01-02';
const label=new Intl.DateTimeFormat('en-GB',{day:'numeric',month:'short',timeZone:'UTC'});
export function deanOptions(postcode:string,now=new Date()){
  const today=londonDateKey(now);
  const choices=[];
  for(const [day,a,b,first,second] of timetable){
    const recycling=day==='Friday'?[second]:[first,second];
    for(const [normal,refuse] of [[a,first],[b,second]]){
      const collections:BinCollection[]=[];
      const common={dateSource:'holiday' as const,frequency:'unknown' as const};
      for(const date of recycling){
        if(date>=today)collections.push({...common,date,bin_type:'recycling',colour:'green',notes:'Recycling boxes and blue bag'});
      }
      if(refuse>=today)collections.push({...common,date:refuse,bin_type:'general',colour:'black',notes:'Black rubbish bin'});
      if(!collections.length)continue;
      collections.sort((x,y)=>x.date.localeCompare(y.date));
      const display=day+' · Black bin normally due '+label.format(new Date(normal));
      const uprn='fd26-'+postcode.toUpperCase().replace(/\s/g,'')+'-'+normal;
      choices.push({choice:{display,postcode,uprn},address:display,collections});
    }
  }
  return choices;
}
const select=(pc:string,id:string)=>deanOptions(pc).find(o=>o.choice.uprn===id);
export const deanHolidays:BinAdapter={
  async lookupAddresses(pc){return deanOptions(pc).map(r=>r.choice);},
  async lookupSelection(pc,id){
    const r=select(pc,id);
    return r?{address:r.address,collections:r.collections}:null;
  },
  async getCollections({postcode,uprn}){return select(postcode,uprn)?.collections??[];},
};
