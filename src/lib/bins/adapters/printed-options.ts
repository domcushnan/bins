import type {BinAddress,BinCollection} from '../types';
import type {BinAdapter} from './base';

export type Option={choice:BinAddress,address:string,collections:BinCollection[],published?:string,southHamsCheck?:import('../types').BinSchedule['southHamsCheck']};

// The opaque choice is not a property ID. Rebuild the list on selection so
// another postcode or an expired calendar cannot be used to return dates.
export function printedOptions(options:(postcode:string)=>Option[]):BinAdapter{
  const select=(pc:string,id:string)=>options(pc).find(o=>o.choice.uprn===id);
  return {
    async lookupAddresses(pc){return options(pc).map(r=>r.choice);},
    async lookupSelection(pc,id){
      const r=select(pc,id);
      return r?{address:r.address,collections:r.collections}:null;
    },
    async getCollections({postcode,uprn}){return select(postcode,uprn)?.collections??[];},
  };
}
