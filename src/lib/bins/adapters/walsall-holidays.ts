import {londonDateKey} from '../collection-time';
import type {BinCollection} from '../types';
import type {BinAdapter} from './base';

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
      collections.push({...common,bin_type:'general',colour:'unknown',notes:'Grey rubbish bin'},
        {...common,bin_type:'recycling',colour:'green',notes:'Green recycling bin'});
    }
    const display='Normally due Friday '+usual;
    const uprn='wal26-'+postcode.toUpperCase().replace(/\s/g,'')+'-'+shifted;
    return {choice:{display,postcode,uprn},address:display,collections};
  }).filter(r=>r.collections.length);
}
const select=(pc:string,id:string)=>walsallOptions(pc).find(o=>o.choice.uprn===id);
export const walsallHolidays:BinAdapter={
  async lookupAddresses(pc){return walsallOptions(pc).map(r=>r.choice);},
  async lookupSelection(pc,id){
    const r=select(pc,id);
    return r?{address:r.address,collections:r.collections}:null;
  },
  async getCollections({postcode,uprn}){return select(postcode,uprn)?.collections??[];},
};
