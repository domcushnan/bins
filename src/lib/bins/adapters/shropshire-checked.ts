import {createHash} from 'node:crypto';
import {londonDateKey} from '../collection-time';
import type {BinCollection} from '../types';
import type {BinAdapter} from './base';
import homes from '../shropshire-checked.json';
import source from '../shropshire-suggestions.json';

// Four exact matches to the council's View Collection Calendar on 18 December.
// A neighbour may have a different service even on the same street.
const buildings:Record<string,string[]>=JSON.parse(source.buildings);
const schedules:Record<string,{general:string[],recycling:string[]}>=homes;
export function shropshireChecked(postcode:string,now=new Date()){
  const today=londonDateKey(now);
  const options=Object.hasOwn(buildings,postcode)?buildings[postcode]:[];
  return options.flatMap(name=>{
    const key=createHash('sha256').update(postcode+'/'+name).digest('hex').slice(0,24);
    const dates=schedules[key];
    if(!dates)return [];
    const collections:BinCollection[]=[];
    for(const bin_type of ['general','recycling'] as const){
      for(const date of dates[bin_type]){
        if(date>=today) collections.push({date,bin_type,colour:bin_type==='general'?'grey':'purple',
          frequency:'unknown',dateSource:'council'});
      }
    }
    if(!collections.length)return [];
    collections.sort((a,b)=>a.date.localeCompare(b.date));
    return [{address:{display:name+', '+postcode,postcode,uprn:'shr-home-'+key},collections}];
  });
}
export const shropshireStored:BinAdapter={
  async lookupAddresses(postcode){return shropshireChecked(postcode).map(x=>x.address);},
  async lookupSelection(postcode,uprn){
    const match=shropshireChecked(postcode).find(x=>x.address.uprn===uprn);
    return match?{address:match.address.display,collections:match.collections}:null;
  },
  async getCollections({postcode,uprn}){
    return shropshireChecked(postcode).find(x=>x.address.uprn===uprn)?.collections??[];
  },
};
