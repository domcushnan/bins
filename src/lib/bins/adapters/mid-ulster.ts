import {load} from 'cheerio';
import type {BinAdapter} from './base';
import type {BinAddress,BinCollection} from '../types';
import {londonDateKey} from '../collection-time';
import {normalisePostcode,assertNotBlocked} from '../parsing';

// Anonymous read-only calendar embedded at https://www.midulstercouncil.org/bins
export const MID_ULSTER_GSS_CODE='N09000009';
const api='https://midulsterbincalendar.azurewebsites.net/api/';

async function read(path:string){
  const response=await fetch(api+path,{signal:AbortSignal.timeout(14000)});
  assertNotBlocked(response,null,'Mid Ulster');
  if(!response.ok) throw new Error('Mid Ulster calendar unavailable');
  return response.json();
}

function spaced(postcode:string){
  return normalisePostcode(postcode).replace(/\s/g,'').replace(/^(BT\d{1,2})(\d[A-Z]{2})$/,'$1 $2');
}

export function midUlsterAddresses(json:unknown,postcode:string){
  const pc=spaced(postcode);
  const rows=(json as {addresses?:unknown})?.addresses;
  if(!Array.isArray(rows)) throw new Error('Mid Ulster address format changed');
  const unique=new Map<string,BinAddress>();
  for(const row of rows){
    const uprn=String(row?.uprn??'').trim();
    const display=String(row?.addressText??'').trim().replace(/\s+/g,' ');
    if(!/^\d{1,12}$/.test(uprn)||!display.toUpperCase().replace(/\s/g,'').endsWith(pc.replace(/\s/g,''))) continue;
    unique.set(uprn,{uprn,display,postcode:pc});
  }
  return [...unique.values()];
}

const months='January February March April May June July August September October November December'.split(' ');
const bins={
  Ref:['general','black'],Rec:['recycling','blue'],Grn:['garden','brown'],
} as const;
// https://www.midulstercouncil.org/resident/holiday-arrangements
const holiday:Record<string,string>={'2026-12-25':'2026-12-19','2027-01-01':'2027-01-02'};

// The widget replaces each marked day number with one or more service
// markers. Validate ordinary numbered cells against the Monday-first grid.
// The short collectiondates response alone omits most of this calendar.
export function midUlsterDates(html:string,now=new Date()){
  const $=load(html);
  const today=londonDateKey(now);
  const events=new Map<string,BinCollection>();
  const tables=$('table.newCalendarTable');
  if(!tables.length) throw new Error('Missing Mid Ulster calendar');
  tables.each((_,table)=>{
    const heading=$(table).find('th').first().text().trim().match(/^([A-Za-z]+) (20\d\d)$/);
    if(!heading || !months.includes(heading[1])) throw new Error('Unexpected calendar heading');
    const month=months.indexOf(heading[1]);
    const year=Number(heading[2]);
    const offset=(new Date(Date.UTC(year,month,1)).getUTCDay()+6)%7;
    const days=new Date(Date.UTC(year,month+1,0)).getUTCDate();
    const rows=$(table).find('tr');
    const names=rows.eq(1).find('td').slice(1).map((_,c)=>$(c).text().trim()).get();
    if(names.join(' ')!=='Mo Tu We Th Fr Sa Su') throw new Error('Unexpected weekday columns');
    let seen=0;
    rows.slice(2).each((week,tr)=>{
      const cells=$(tr).find('td').slice(1);
      if(cells.length!==7) throw new Error('Incomplete calendar week');
      cells.each((column,cell)=>{
        const day=week*7+column+1-offset;
        const value=$(cell).text().trim();
        if(day<1||day>days){
          if(value) throw new Error('Unexpected calendar padding');
          return;
        }
        seen++;
        if(value===String(day)) return;
        const marker=/(Ref|Rec|Grn) date based on Round Name/g;
        const services=[...value.matchAll(marker)];
        if(!services.length||value.replace(marker,'').trim()) throw new Error('Unrecognised collection cell');
        const normal=new Date(Date.UTC(year,month,day)).toISOString().slice(0,10);
        const date=holiday[normal]??normal;
        if(date<today) return;
        for(const match of services){
          const [bin_type,colour]=bins[match[1] as keyof typeof bins];
          events.set(date+bin_type,{date,bin_type,colour,frequency:'unknown',dateSource:holiday[normal]?'holiday':'calendar'});
        }
      });
    });
    if(seen!==days) throw new Error('Incomplete calendar month');
  });
  return [...events.values()].sort((a,b)=>a.date.localeCompare(b.date));
}

async function lookupAddresses(postcode:string){
  const pc=spaced(postcode);
  if(!/^BT\d{1,2} \d[A-Z]{2}$/.test(pc)) return [];
  return midUlsterAddresses(await read('addresses/'+encodeURIComponent(pc)),pc);
}
export const midUlsterAdapter:BinAdapter={
  lookupAddresses,
  async getCollections({postcode,uprn}){
    if(!/^\d{1,12}$/.test(uprn)) return [];
    const choices=await lookupAddresses(postcode);
    if(!choices.some(a=>a.uprn===uprn)) return [];
    const data=await read('calendarhtml/'+uprn);
    if(typeof data?.calendarHTML!=='string') throw new Error('Calendar unavailable');
    return midUlsterDates(data.calendarHTML);
  },
};
