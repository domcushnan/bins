import {createHash} from 'node:crypto';
import {londonDateKey} from '../collection-time';
import type {BinCollection} from '../types';
import type {BinAdapter} from './base';
import data from '../blackburn-rounds.json';
import source from '../blackburn-suggestions.json';

const buildings:Record<string,string[]>=JSON.parse(source.buildings);
const confirmed:Record<string,string>=data.homes;
const hash=(s:string)=>createHash('sha256').update(s).digest('hex').slice(0,24);
const labels:Record<string,string>={
  blue:'Blue bin (paper and cardboard)',grey:'Grey bin (glass, metals and plastics)',
  burgundy:'Burgundy bin (general waste)',
};
const short=new Intl.DateTimeFormat('en-GB',{weekday:'short',day:'numeric',month:'short',timeZone:'Europe/London'});

export function blackburnChoices(postcode:string,now=new Date()){
  const today=londonDateKey(now);
  const homes=[],calendars=[];
  const options=Object.hasOwn(buildings,postcode)?buildings[postcode]:[];
  for(const [id,dates] of Object.entries(data.rounds)){
    const visits=Object.entries(dates).filter(([d])=>d>=today);
    if(!visits.length)continue;
    const collections:BinCollection[]=[];
    for(const [date,colour] of visits){
      collections.push({date,bin_type:colour==='burgundy'?'general':'recycling',colour,frequency:'unknown',
        notes:labels[colour],dateSource:'council'});
      // All sampled calendars explicitly put the weekly caddy beside the other bin.
      collections.push({date,bin_type:'food',colour:'unknown',frequency:'weekly',
        notes:'Food caddy (same day)',dateSource:'calendar'});
    }
    for(const name of options){
      const key=hash(postcode+'/'+name);
      if(confirmed[key]!==id)continue;
      homes.push({address:{postcode,display:name+', '+postcode,uprn:'bwd-home-'+key},collections});
    }
    // A weekday or just the burgundy date cannot distinguish the cycles.
    const sample=visits.slice(0,4);
    if(new Set(sample.map(([,colour])=>colour)).size<3)continue;
    const display=sample.map(([d,colour])=>short.format(new Date(d))+' '+colour).join(' · ');
    calendars.push({address:{postcode,display,uprn:'bwd-round-'+hash(postcode+'/'+id)},collections});
  }
  return [...homes,...calendars];
}

export const blackburnStored:BinAdapter={
  async lookupAddresses(postcode){return blackburnChoices(postcode).map(o=>o.address);},
  async lookupSelection(postcode,uprn){
    const choice=blackburnChoices(postcode).find(o=>o.address.uprn===uprn);
    if(!choice)return null;
    return {address:uprn.startsWith('bwd-home-')?choice.address.display:'Selected collection calendar, '+postcode,collections:choice.collections};
  },
  async getCollections({postcode,uprn}){
    return blackburnChoices(postcode).find(o=>o.address.uprn===uprn)?.collections??[];
  },
};
