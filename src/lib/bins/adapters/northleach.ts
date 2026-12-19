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

// November 2026 ONSPD, active small users in E07000079, built-up area
// E63018642 and parish E04004252. Centres only, never assign a round.
// Source: Office for National Statistics licensed under the Open Government
// Licence v.3.0. Contains OS data © Crown copyright and database right 2026.
// Contains Royal Mail data © Royal Mail copyright and Database right 2026.
// Contains GeoPlace data © Local Government Information House Limited
// copyright and database right 2026.
const town=new Set('AL AN AW BE BG DA ED EE EG EH EJ EL EN EP ER ES ET EU EW EX EY EZ FA FB HA HB HD HE HF HG HH HJ HL HN HP HQ HR HS HT HU HW HX HY HZ JA JB JD JE JF JG JH JJ JQ LH LR LS PA PB PD PE PF PG PH PQ QH QJ QQ RL RN'.split(' '));
export function northleachPostcode(pc:string){
  const key=pc.toUpperCase().replace(/\s/g,'');
  return key.startsWith('GL543') && town.has(key.slice(5));
}
function homes(postcode:string,now:Date){
  if(!northleachPostcode(postcode)||londonDateKey(now)>northleachEnd)return [];
  const key=postcode.toUpperCase().replace(/\s/g,'');
  if(key!==buildings.postcode.replace(' ',''))return [{
    postcode,display:'I use the Northleach Thursday round',uprn:'nl26-town-'+key,
  }];
  return buildings.streets.flatMap(({street,numbers})=>numbers.map(number=>({
    postcode,display:number+' '+street+', Northleach',uprn:'nl26-'+street.replace(' ','')+'-'+number,
  })));
}
export function northleachOptions(postcode:string,now=new Date()){
  const today=londonDateKey(now);
  const collections=dates.filter(c=>c.date>=today);
  return homes(postcode,now).map(choice=>({choice,address:choice.display,collections}));
}
export const northleach:BinAdapter={
  async lookupAddresses(postcode){return homes(postcode,new Date());},
  async getCollections({postcode,uprn}){
    return northleachOptions(postcode).find(row=>row.choice.uprn===uprn)?.collections??[];
  },
};
