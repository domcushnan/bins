import {z} from 'zod';
import {binableArea,cities,codes} from './binable-areas';
import {collectionDateKey,londonDateKey} from './collection-time';
import type {BinSchedule} from './types';

const copy=z.object({
  provider:z.literal('binable'),gss_code:z.enum(codes),postcode:z.string().regex(/^[A-Z]{1,2}\d{1,2} \d[A-Z]{2}$/),
  address:z.string().min(1).max(140),cached_at:z.iso.datetime(),expires_at:z.iso.datetime(),
  collections:z.array(z.object({
    date:z.string().refine(d=>collectionDateKey(d)===d),
    colour:z.enum(['blue','brown','black','green','unknown']),
    bin_type:z.enum(['general','recycling','food','garden']),
    frequency:z.literal('unknown'),dateSource:z.literal('calendar'),
  })).min(1).max(2000),
});
export const DEVICE_KEY='bins:binable:home:1';
export const lifetime=86400000;

export function readCopy(raw:string|null,now=new Date()):BinSchedule|null{
  if(!raw || raw.length>300000)return null;
  try{
    const s=copy.parse(JSON.parse(raw));
    const age=now.getTime()-Date.parse(s.cached_at);
    if(age<0||age>=lifetime||!binableArea(s.gss_code,s.postcode)||
      !s.address.endsWith(', '+s.postcode)||!/^\d+[a-z]? [^,]+, /i.test(s.address))return null;
    const collections=s.collections.filter(c=>c.date>=londonDateKey(now));
    if(!collections.length)return null;
    return {...s,collections,uprn:'',council:cities[s.gss_code]};
  }catch{return null;}
}

export function sameHome(a:BinSchedule,b:BinSchedule){
  return a.gss_code===b.gss_code && a.postcode===b.postcode &&
    a.address.toLowerCase()===b.address.toLowerCase();
}
export function compareVisits(a:BinSchedule,b:BinSchedule,now=new Date()){
  if(!sameHome(a,b))return null;
  const today=londonDateKey(now);
  const keys=(s:BinSchedule)=>new Set(s.collections.filter(c=>c.date>=today)
    .map(c=>[c.date,c.bin_type,c.colour].join('/')));
  const old=keys(a), current=keys(b);
  return {added:[...current].filter(k=>!old.has(k)).length,
    missing:[...old].filter(k=>!current.has(k)).length};
}
