import {streets} from '../../../../public/uplands-open.json';
import {londonDateKey} from '../collection-time';
import type {BinAdapter} from './base';

// Council Castle & Uplands guide /media/528 and 2025-26 student guide /media/734.
// https://swanseabaynews.com/bin-day-christmas-changes-in-swansea-npt-and-carmarthenshire/
// Only weekly food is independent of pink/green rotation.
export const uplandsEnd='2026-12-31';
export function uplandsHomes(pc:string){
  const postcode=pc.toUpperCase().replace(/\s/g,'').replace(/(.{3})$/,' $1');
  if(!Object.hasOwn(streets,postcode)||londonDateKey(new Date())>uplandsEnd)return [];
  return streets[postcode as keyof typeof streets].map(display=>({
    postcode,display,uprn:'sw26-'+postcode.replace(' ','')+'-'+display.split(' ')[0],
  }));
}
export const uplands:BinAdapter={
  async lookupAddresses(pc){return uplandsHomes(pc);},
  async getCollections({postcode,uprn}){
    if(!uplandsHomes(postcode).some(a=>a.uprn===uprn))return [];
    const today=londonDateKey(new Date());
    return ['2026-12-23',uplandsEnd].filter(d=>d>=today).map(date=>({
      date,bin_type:'food',dateSource:'holiday',frequency:'weekly',colour:'unknown',
    }));
  },
};
