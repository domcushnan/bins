import {createHash} from 'node:crypto';
import {bagVisit,lastBagDate,uplandsCalendar,uplandsBags} from '../uplands-bags';
import type {BinCollection} from '../types';
import {streets} from '../../../../public/uplands-open.json';
import {londonDateKey} from '../collection-time';
import type {BinAdapter} from './base';

// Council Castle & Uplands guide /media/528 and 2025-26 student guide /media/734.
// https://swanseabaynews.com/bin-day-christmas-changes-in-swansea-npt-and-carmarthenshire/
// Only weekly food is independent of pink/green rotation. Separate postcode
// and house number checks on 18 December identified two green-week homes.
// Hash the complete open label so a change of street invalidates the match.
const greenOn23=new Set([
  '155d6b75749d7fbdb453d3ef',
  '1f893cb3156a3ac3d60a4472',
]);
const festiveEnd='2026-12-31';
function checked(home:{postcode:string,display:string}){
  return greenOn23.has(createHash('sha256').update(home.postcode+'/'+home.display).digest('hex').slice(0,24));
}
export function uplandsHomes(pc:string,now=new Date()){
  const postcode=pc.toUpperCase().replace(/\s/g,'').replace(/(.{3})$/,' $1');
  const today=londonDateKey(now);
  if(!Object.hasOwn(streets,postcode)||today>lastBagDate)return [];
  return streets[postcode as keyof typeof streets].map(display=>({
    postcode,display,uprn:'sw26-'+postcode.replace(' ','')+'-'+display.split(' ')[0],
  })).filter(home=>today<=festiveEnd||checked(home));
}
export function uplandsOptions(postcode:string,now=new Date()){
  return uplandsHomes(postcode,now).map(home=>{
    const today=londonDateKey(now);
    const food:BinCollection[]=['2026-12-23',festiveEnd].filter(d=>d>=today).map(date=>({
      date,bin_type:'food',dateSource:'holiday',frequency:'weekly',colour:'unknown',
    }));
    const collections=[...food];
    if(checked(home)){
      collections.push(...uplandsBags(food,'green'));
      for(const [date,week] of uplandsCalendar){
        if(date<today)continue;
        collections.push(...bagVisit(date,week,'calendar'),
          {date,bin_type:'food',dateSource:'estimate',frequency:'weekly',colour:'unknown',notes:'Food waste · weekly estimate'});
      }
      collections.sort((a,b)=>a.date.localeCompare(b.date));
    }
    return {choice:home,address:home.display,collections};
  });
}
export const uplands:BinAdapter={
  async lookupAddresses(pc){return uplandsHomes(pc);},
  async getCollections({postcode,uprn}){
    return uplandsOptions(postcode).find(row=>row.choice.uprn===uprn)?.collections??[];
  },
};
