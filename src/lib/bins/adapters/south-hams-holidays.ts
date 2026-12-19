import {createHash} from 'node:crypto';
import homes from '../../../../public/south-hams-open.json';
import checked from '../south-hams-checked.json';
import {londonDateKey} from '../collection-time';
import type {BinCollection} from '../types';
import {printedOptions} from './printed-options';

// Council timetable reported 17 Dec 2026 at
// https://www.totnes-today.co.uk/news/south-hams-bin-collections-announced-for-christmas-and-new-year-period-981228
// Confirm the full set of black bin dates with the resident. Only standard
// weekly food and recycling rounds sharing that weekday are represented.
const table=[
  ['Monday','28 Dec & 11 Jan','4 Jan','2026-12-30','2027-01-06','2027-01-12'],
  ['Tuesday','29 Dec & 12 Jan','5 Jan','2026-12-31','2027-01-07','2027-01-13'],
  ['Wednesday','30 Dec & 13 Jan','6 Jan','2027-01-02','2027-01-08','2027-01-14'],
  ['Thursday','31 Dec & 14 Jan','7 Jan','2027-01-04','2027-01-09','2027-01-15'],
  ['Friday','25 Dec & 8 Jan','1 Jan & 15 Jan','2026-12-29','2027-01-05','2027-01-11','2027-01-16'],
];
export function southHamsOptions(postcode:string,now=new Date()){
  const today=londonDateKey(now);
  const choices=[];
  for(const [day,a,b,...dates] of table){
    for(const [parity,normal] of [a,b].entries()){
      const collections:BinCollection[]=[];
      for(const [i,date] of dates.entries()){
        if(date<today)continue;
        const common={date,dateSource:'holiday' as const,frequency:'unknown' as const};
        collections.push({...common,bin_type:'recycling',colour:'unknown',notes:'Recycling boxes and sack'},
          {...common,bin_type:'food',colour:'unknown',notes:'Food caddy'});
        if(i%2===parity)collections.push({...common,bin_type:'general',colour:'black',notes:'Black rubbish bin'});
      }
      if(!collections.length)continue;
      const display=day+' · Black bin normally due '+normal;
      const uprn='sh26-'+postcode.toUpperCase().replace(/\s/g,'')+'-'+day+'-'+parity;
      choices.push({choice:{display,postcode,uprn},address:display,collections});
    }
  }
  return choices;
}
// One picker selection per postcode. Only the first recycling visit and
// any dated refuse visit were supplied by the checker. No separate food date.
export function southHamsHomes(postcode:string,now=new Date()){
  const today=londonDateKey(now);
  if(today<'2026-12-18' || today>'2027-01-16' || !Object.hasOwn(homes,postcode))return [];
  return homes[postcode as keyof typeof homes].flatMap(name=>{
    const key=createHash('sha256').update(postcode+'/'+name).digest('hex').slice(0,24);
    const match=checked[key as keyof typeof checked];
    if(!match || today<match.verified)return [];
    const {day,recycling,refuse,parity}=match;
    // Both holiday phases share recycling. A missing refuse phase must
    // never create a refuse visit from the default option.
    const holiday=southHamsOptions(postcode,now).find(o=>o.choice.uprn.endsWith('-'+day+'-'+(parity??0)));
    if(!holiday)return [];
    const collections:BinCollection[]=[];
    const add=(date:string,bin_type:BinCollection['bin_type'],dateSource:BinCollection['dateSource'],notes:string)=>{
      if(date>=today)collections.push({date,bin_type,dateSource,notes,frequency:'unknown',
        colour:bin_type==='general'?'black':'unknown'});
    };
    add(recycling,'recycling','council','Recycling boxes and sack');
    add(recycling,'food','estimate','Food caddy · weekly reminder');
    if(refuse===recycling)add(refuse,'general','council','Black rubbish bin');
    for(const event of holiday.collections){
      if(event.date<=recycling || (event.bin_type==='general' && parity===null))continue;
      if(event.bin_type==='food')add(event.date,'food','estimate','Food caddy · weekly reminder');
      else if(event.bin_type==='general'){
        if(event.date===refuse)add(event.date,'general','council','Black rubbish bin');
        else add(event.date,'general','estimate','Black rubbish bin · estimated');
      }else add(event.date,'recycling','holiday','Recycling · holiday timetable');
    }
    const display=name+', '+postcode;
    return [{choice:{postcode,uprn:'sh26-home-'+key,display},address:display,collections,
      southHamsCheck:{verified:match.verified,hasRefuse:refuse!==null}}];
  });
}
export function southHamsChoices(postcode:string,now=new Date()){
  return [...southHamsHomes(postcode,now),...southHamsOptions(postcode,now)];
}
export const southHamsHolidays=printedOptions(southHamsChoices);
