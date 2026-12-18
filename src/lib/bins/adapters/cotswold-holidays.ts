import type {BinAdapter} from './base';
import type {BinCollection} from '../types';
import {londonDateKey} from '../collection-time';
import {northleach} from './northleach';

// District notice published by Moreton-in-Marsh Town Council, 17 Dec 2026.
// https://moretoninmarshtowncouncil.gov.uk/wp-content/uploads/2026/11/Christmas-Collection-2026.jpg
// Each pair is [ordinary date, actual date]. Do not infer a property round.
const table=[
  ['Monday',   ['2026-12-21','2026-12-19'],['2026-12-28','2026-12-28'],['2027-01-04','2027-01-04']],
  ['Tuesday',  ['2026-12-22','2026-12-21'],['2026-12-29','2026-12-29'],['2027-01-05','2027-01-05']],
  ['Wednesday',['2026-12-23','2026-12-22'],['2026-12-30','2026-12-30'],['2027-01-06','2027-01-06']],
  ['Thursday', ['2026-12-24','2026-12-23'],['2026-12-31','2026-12-31'],['2027-01-07','2027-01-07']],
  ['Friday',   ['2026-12-25','2026-12-24'],['2027-01-01','2027-01-02'],['2027-01-08','2027-01-08']],
] as const;
export const cotswoldEnd='2027-01-08';
const format=new Intl.DateTimeFormat('en-GB',{timeZone:'UTC',day:'numeric',month:'short'});

export function cotswoldOptions(postcode:string,now=new Date()){
  const today=londonDateKey(now);
  const result=[];
  for(const [weekday,...weeks] of table){
    const remaining=weeks.filter(([,actual])=>actual>=today);
    if(!remaining.length)continue;
    for(const phase of [0,1,2]){
      const selected=weeks.filter((_,i)=>i%2===phase);
      if(phase!==2 && !selected.some(([,actual])=>actual>=today))continue;
      const dates=selected.map(([day])=>format.format(new Date(day))).join(' and ');
      const display=weekday+' · '+(dates?'Rubbish and recycling normally due '+dates:'Show food only');
      const uprn='cd26-'+postcode.toUpperCase().replace(/\s/g,'')+'-'+weeks[0][0]+'-'+phase;
      const collections:BinCollection[]=[];
      for(const pair of remaining){
        const base={date:pair[1],dateSource:'holiday',frequency:'unknown',colour:'unknown'} as const;
        if(selected.includes(pair)){
          collections.push({...base,bin_type:'general',notes:'General waste'},
            {...base,bin_type:'recycling',notes:'Recycling'});
        }
        collections.push({...base,bin_type:'food',notes:'Food waste'});
      }
      result.push({choice:{postcode,display,uprn},collections});
    }
  }
  return result;
}

export const cotswoldHolidays:BinAdapter={
  async lookupAddresses(postcode){
    return [...await northleach.lookupAddresses(postcode),...cotswoldOptions(postcode).map(o=>o.choice)];
  },
  async getCollections(address){
    if(address.uprn.startsWith('nl26-'))return northleach.getCollections(address);
    return cotswoldOptions(address.postcode).find(o=>o.choice.uprn===address.uprn)?.collections??[];
  },
};
