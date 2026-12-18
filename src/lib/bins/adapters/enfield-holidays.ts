import {londonDateKey} from '../collection-time';
import type {BinCollection} from '../types';
import type {BinAdapter} from './base';

// https://www.enfield.gov.uk/services/rubbish-and-recycling/christmas-and-new-year-rubbish-and-recycling-collections
// Normal dates and actual dates in service order. The resident must confirm
// the complete order of their bins. No projection into the May 2027 changes.
const table=[
  ['Monday','28 Dec / 4 Jan','2026-12-29','2027-01-05'],
  ['Tuesday','29 Dec / 5 Jan','2026-12-30','2027-01-06'],
  ['Wednesday','30 Dec / 6 Jan','2026-12-31','2027-01-07'],
  ['Thursday','24 Dec / 31 Dec / 7 Jan','2026-12-24','2027-01-02','2027-01-08'],
  ['Friday','25 Dec / 1 Jan / 8 Jan','2026-12-28','2027-01-04','2027-01-09'],
];
export function enfieldOptions(postcode:string,now=new Date()){
  const today=londonDateKey(now);
  const choices=[];
  for(const [day,usual,...dates] of table){
    for(const first of ['general','recycling']){
      const collections:BinCollection[]=[];
      const order:string[]=[];
      for(const [i,date] of dates.entries()){
        const rubbish=(first==='general')===(i%2===0);
        order.push(rubbish?'Rubbish':'Recycling');
        if(date<today)continue;
        const common={date,dateSource:'holiday' as const,frequency:'unknown' as const};
        collections.push(rubbish?{...common,bin_type:'general',colour:'unknown',notes:'Black or grey rubbish bin'}:
          {...common,bin_type:'recycling',colour:'blue',notes:'Blue recycling bin'});
        collections.push({...common,bin_type:'food',colour:'brown',notes:'Brown food bin'});
      }
      if(!collections.length)continue;
      const display=day+' · '+usual+' · '+order.join(' / ');
      const uprn='en26-'+postcode.toUpperCase().replace(/\s/g,'')+'-'+day+'-'+first;
      choices.push({choice:{display,postcode,uprn},address:display,collections});
    }
  }
  return choices;
}
const select=(pc:string,id:string)=>enfieldOptions(pc).find(o=>o.choice.uprn===id);
export const enfieldHolidays:BinAdapter={
  async lookupAddresses(pc){return enfieldOptions(pc).map(r=>r.choice);},
  async lookupSelection(pc,id){
    const r=select(pc,id);
    return r?{address:r.address,collections:r.collections}:null;
  },
  async getCollections({postcode,uprn}){return select(postcode,uprn)?.collections??[];},
};
