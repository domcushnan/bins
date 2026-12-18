import type {BinAdapter} from './base';
import type {BinCollection} from '../types';
import {londonDateKey} from '../collection-time';
import buildings from '../../../../public/northleach-open.json';

// Town notice, no property enquiry or extrapolation.
// https://www.northleach.gov.uk/2026/12/changes-to-bin-collections-christmas-2026/
export const northleachEnd='2027-01-14';
const dates:BinCollection[]=[
  ['2026-12-23','food','Food waste'],
  ['2026-12-31','general','General waste'],
  ['2026-12-31','recycling','Recycling'],
  ['2026-12-31','food','Food waste'],
  [northleachEnd,'garden','Garden waste (subscribers only)'],
].map(([date,type,notes])=>({date,bin_type:type as BinCollection['bin_type'],notes,
  frequency:'unknown',colour:'unknown',dateSource:'holiday'}));

export function northleachPostcode(pc:string){
  return pc.toUpperCase().replace(/\s/g,'')===buildings.postcode.replace(' ','');
}
function homes(postcode:string){
  if(!northleachPostcode(postcode)||londonDateKey(new Date())>northleachEnd)return [];
  return buildings.streets.flatMap(({street,numbers})=>numbers.map(number=>({
    postcode,display:number+' '+street+', Northleach',uprn:'nl26-'+street.replace(' ','')+'-'+number,
  })));
}
export const northleach:BinAdapter={
  async lookupAddresses(postcode){return homes(postcode);},
  async getCollections({postcode,uprn}){
    if(!homes(postcode).some(a=>a.uprn===uprn))return [];
    const today=londonDateKey(new Date());
    return dates.filter(c=>c.date>=today);
  },
};
