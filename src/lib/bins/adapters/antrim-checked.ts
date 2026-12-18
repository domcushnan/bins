import {createHash} from 'node:crypto';
import homes from '../../../../public/antrim-open.json';
import checked from '../antrim-checked.json';
import {londonDateKey} from '../collection-time';
import type {BinCollection} from '../types';
import type {BinAdapter} from './base';

// Four public Whitespace selections on 18 Dec 2026. Only the two Larne
// homes include council blue bins. The council’s festive
// notice confirms the Carrickfergus moves to 21 Dec and 4 Jan.
// https://www.midandeastantrim.gov.uk/holidayarrangements
export function antrimChecked(postcode:string,now=new Date()){
  if(!Object.hasOwn(checked,postcode))return [];
  const pc=postcode as keyof typeof checked;
  const {key,events}=checked[pc];
  const name=homes[pc].find(label=>createHash('sha256').update(pc+'/'+label).digest('hex').slice(0,24)===key);
  if(!name)return [];
  const today=londonDateKey(now);
  const collections:BinCollection[]=[];
  for(const [date,colour] of events){
    if(date<today)continue;
    if(colour==='blue'){
      collections.push({date,colour,bin_type:'recycling',notes:'Blue bin (dry recycling)',
        frequency:'unknown',dateSource:'council'});
      continue;
    }
    if(colour!=='black' && colour!=='brown')return [];
    collections.push({date,colour,dateSource:'council',frequency:'unknown',
      bin_type:colour==='black'?'general':'garden',
      notes:colour==='black'?'Black bin (refuse)':'Brown bin (food and garden waste)'});
  }
  if(!collections.length)return [];
  return [{address:{postcode,display:name+', '+pc,uprn:'mea-home-'+key},collections}];
}

export const antrimStored:BinAdapter={
  async lookupAddresses(pc){return antrimChecked(pc).map(x=>x.address);},
  async lookupSelection(pc,id){
    const row=antrimChecked(pc).find(x=>x.address.uprn===id);
    return row?{address:row.address.display,collections:row.collections}:null;
  },
  async getCollections({postcode,uprn}){
    return antrimChecked(postcode).find(x=>x.address.uprn===uprn)?.collections??[];
  },
};
