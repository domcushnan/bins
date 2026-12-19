import {createHash} from 'node:crypto';
import {londonDateKey} from '../collection-time';
import type {BinCollection} from '../types';
import type {BinAdapter} from './base';
import open from '../../../../public/bucks-open.json';
import days from '../bucks-days.json';
import areas from '../bucks-areas.json';
import type {BucksArea} from '../types';

// See scripts/bucks-areas.py. No weekday or rotation is inferred from a district.
const north=new Set(areas.north.split(' '));
const south=new Set(areas.south.split(' '));
export function bucksArea(postcode:string):BucksArea{
  const pc=postcode.replace(/\s/g,'').toUpperCase();
  return north.has(pc)?'north':south.has(pc)?'south':'unknown';
}

// https://www.buckinghamshire.gov.uk/waste/christmas-collections/
// The revised dates apply to normal service days, not to specific bin colours.
export const revised:Record<string,string>={
  '2026-12-25':'2026-12-29','2026-12-28':'2026-12-30','2026-12-29':'2026-12-31',
  '2026-12-30':'2027-01-02','2026-12-31':'2027-01-04','2027-01-01':'2027-01-05',
  '2027-01-04':'2027-01-06','2027-01-05':'2027-01-07','2027-01-06':'2027-01-08',
  '2027-01-07':'2027-01-09','2027-01-08':'2027-01-11','2027-01-11':'2027-01-12',
  '2027-01-12':'2027-01-13','2027-01-13':'2027-01-14','2027-01-14':'2027-01-15',
  '2027-01-15':'2027-01-16',
};
const weekdays=['Monday','Tuesday','Wednesday','Thursday','Friday'];
const labels:Record<string,string[]>=open;
const suggestions:Record<string,string>=days;
const hash=(text:string)=>createHash('sha256').update(text).digest('hex').slice(0,24);
const start='2026-12-18';
export const bucksEnd='2027-01-16';
export function bucksOptions(postcode:string,now=new Date()){
  const today=londonDateKey(now);
  if(today<start || today>bucksEnd)return [];
  const area=bucksArea(postcode);
  const groups=weekdays.map(day=>({day,display:day}));
  // Six open labels matched the September North round layer by open
  // reference. Week 1 has no verified epoch. Always ask for the rotation.
  if(Object.hasOwn(labels,postcode))for(const label of labels[postcode]){
    const day=suggestions[hash(postcode+'/'+label)];
    if(day)groups.unshift({day,display:label+', '+postcode+' · '+day});
  }
  return groups.flatMap(({day,display})=>{
    const index=weekdays.indexOf(day);
    const anchor=index===4?11:index+14;
    const reference=Date.UTC(2026,11,anchor);
    return (['general','recycling','food'] as const).flatMap(mode=>{
      const collections:BinCollection[]=[];
      const visits:{normal:string;date:string}[]=[];
      for(let week=1;week<=5;week++){
        const normal=new Date(reference+week*7*86400000).toISOString().slice(0,10);
        if(normal>'2027-01-15')break;
        const date=revised[normal]??normal;
        if(date<today)continue;
        if(mode==='food')visits.push({normal,date});
        if(mode!=='food'){
          const general=(mode==='general')===(week%2===0);
          collections.push({date,bin_type:general?'general':'recycling',colour:'unknown',
            frequency:'fortnightly',dateSource:'estimate'});
        }
        collections.push({date,bin_type:'food',colour:'unknown',frequency:'weekly',
          dateSource:revised[normal]?'holiday':'estimate'});
      }
      if(!collections.length)return [];
      const bin=mode==='general'?'General waste':mode==='recycling'?'Recycling':'Food waste only';
      const option=mode==='food'?bin:bin+' on '+anchor+' December 2026';
      const uprn='bucks-'+hash(postcode+'/'+display+'/'+mode);
      return [{address:{postcode,display:display+' | '+option,uprn,...(mode==='food'?{bucksVisits:visits}:{})},collections:collections.map(c=>({...c,bucksArea:area}))}];
    });
  });
}
export const bucksFestive:BinAdapter={
  async lookupAddresses(pc){return bucksOptions(pc).map(o=>o.address);},
  async lookupSelection(pc,id){
    const entry=bucksOptions(pc).find(o=>o.address.uprn===id);
    return entry?{address:entry.address.display,collections:entry.collections}:null;
  },
  async getCollections({postcode,uprn}){
    return bucksOptions(postcode).find(o=>o.address.uprn===uprn)?.collections??[];
  },
};
