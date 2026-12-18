import {createHash} from 'node:crypto';
import {londonDateKey} from '../collection-time';
import type {BinCollection} from '../types';
import type {BinAdapter} from './base';
import data from '../ipswich-streets.json';

const streets:Record<string,[number,string[]]>=JSON.parse(data.streets);
const days=['','','Tuesday','Wednesday','Thursday','Friday'];
// https://www.ipswich.gov.uk/waste-and-recycling/household-waste-and-recycling-collections-christmas-and-new-year-202627
// The second week is blue on Tuesday/Wednesday, green-lidded on Thursday/Friday.
// Street checks on 18 December also confirmed the adjacent dates below.
const festive:Record<number,string[]>={
  2:['2026-12-22','2026-12-29'],3:['2026-12-23','2026-12-30'],
  4:['2026-12-24','2026-12-31'],5:['2026-12-28','2027-01-02'],
};
const bins={
  black:['general','Black bin (refuse)'],blue:['recycling','Blue recycling bin'],
  green:['recycling','Green-lidded recycling bin'],brown:['garden','Brown bin (subscribers only)'],
  unknown:['food','Food waste caddy'],
} as const;

function calendar(day:number,matched:boolean,today:string){
  const events:BinCollection[]=[];
  function visit(date:string,colour:'black'|'blue'|'green',garden=false){
    if(date<today)return;
    for(const key of ['unknown',colour,...(garden?['brown'] as const:[])] as const){
      const [bin_type,notes]=bins[key];
      events.push({date,colour:key,bin_type,notes,frequency:'unknown',dateSource:'calendar'});
    }
  }
  if(matched && day===5)visit('2026-12-18','blue');
  visit(festive[day][0],'black');
  visit(festive[day][1],day<4?'blue':'green');
  if(matched){
    if(day===2){visit('2027-01-05','black');visit('2027-01-12','green',true);}
    if(day===4){visit('2027-01-07','black');visit('2027-01-14','blue',true);}
    if(day===5)visit('2027-01-08','black',true);
  }
  return events;
}

export function ipswichOptions(postcode:string,now=new Date()){
  const today=londonDateKey(now);
  const entries=[];
  const street=Object.hasOwn(streets,postcode)?streets[postcode]:null;
  if(street){
    const [day,homes]=street;
    const collections=calendar(day,true,today);
    if(collections.length)for(const home of homes){
      const uprn='ip27-home-'+createHash('sha256').update(postcode+'/'+home).digest('hex').slice(0,24);
      entries.push({address:{postcode,uprn,display:home+', '+postcode},collections});
    }
  }
  for(const day of [2,3,4,5]){
    const collections=calendar(day,false,today);
    if(collections.length)entries.push({address:{postcode,uprn:'ip27-day-'+postcode.replace(/ /g,'')+'-'+day,
      display:days[day]+' collections'},collections});
  }
  return entries;
}

export function ipswichPlan(row:unknown){
  const r=row as Record<string,unknown>|null;
  return r?.gss_code==='E07000202' && r.active===false && r.adapter_type==='custom' && r.scrape_status==='error' &&
    r.last_success===null && r.last_scraped===null &&
    r.notes==='Works from a home connection but the council site does not answer Vercel; inactive, no workaround.';
}

export const ipswichFestive:BinAdapter={
  async lookupAddresses(postcode){return ipswichOptions(postcode).map(x=>x.address);},
  async lookupSelection(postcode,uprn){
    const entry=ipswichOptions(postcode).find(x=>x.address.uprn===uprn);
    return entry?{address:entry.address.display,collections:entry.collections}:null;
  },
  async getCollections({postcode,uprn}){return ipswichOptions(postcode).find(x=>x.address.uprn===uprn)?.collections??[];},
};
