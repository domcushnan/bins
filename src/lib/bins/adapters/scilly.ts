import { createHash } from 'node:crypto';
import { load } from 'cheerio';
import type { BinAdapter } from './base';
import type { BinCollection } from '../types';
import { londonDateKey } from '../collection-time';

const timetable='https://scilly.gov.uk/node/3766';
const stMarys=(pc:string)=>/^TR210[A-Z]{2}$/.test(pc.toUpperCase().replace(/\s/g,''));
const normal=(s:string)=>s.toLowerCase().replace(/['’]/g,'').replace(/\s+/g,' ').trim();

export function scillyRounds(html:string) {
  const $=load(html);
  const table=$('table').filter((_,t)=>$(t).find('tr').first().find('th,td')
    .map((_,c)=>$(c).text().trim()).get().join('|')==='Tuesday|Wednesday|Thursday|Friday');
  if(table.length!==1) throw new Error('St Marys timetable unavailable');
  const rounds=new Map<string,{display:string,weekday:number}>();
  table.find('tr').slice(1).each((_,row)=>{
    const cells=$(row).find('td');
    if(cells.length!==4 || cells.is('[colspan],[rowspan]')) throw new Error('Unexpected round layout');
    cells.each((i,cell)=>{
      const display=$(cell).text().replace(/\s+/g,' ').trim();
      if(!display) return;
      if(rounds.has(normal(display))) throw new Error('Ambiguous round');
      rounds.set(normal(display),{display,weekday:i+2});
    });
  });
  if(!rounds.size) throw new Error('Empty timetable');
  return [...rounds.values()];
}

// https://scilly.gov.uk/node/6085 — both streams move together.
// Include postponed pickups even when the original Friday has passed.
const revised:Record<string,string>={'2026-12-25':'2026-12-29','2027-01-01':'2027-01-04'};
export function scillyDates(weekday:number,now=new Date()) {
  const today=londonDateKey(now);
  const rows:BinCollection[]=[];
  for(let i=-4;i<28;i++){
    const day=new Date(Date.parse(today)+i*86400000);
    if(day.getUTCDay()!==weekday) continue;
    const regular=day.toISOString().slice(0,10);
    const date=revised[regular]??regular;
    if(date<today) continue;
    // Council household table, node/3766. The sacks and glass box go out together.
    for(const [bin_type,colour] of [['general','black'],['recycling','blue'],['recycling','red'],['glass','black']] as const){
      rows.push({date,bin_type,frequency:'weekly',colour,
        dateSource:date===regular?'estimate':'holiday'});
    }
  }
  return rows;
}

async function choices(postcode:string){
  if(!stMarys(postcode)) return [];
  // A single public timetable for all St Mary's residents. No resident
  // input goes to the council. Refresh it independently of individual streets.
  const res=await fetch(timetable,{next:{revalidate:86400},signal:AbortSignal.timeout(9000)});
  if(!res.ok) throw new Error('St Marys timetable HTTP '+res.status);
  const rounds=scillyRounds(await res.text());
  // Individual site numbers confirmed in Council of the Isles of Scilly
  // records P/26/002/TWA, P/25/040/HH and P/26/070/HH respectively.
  // Never interpolate missing houses or store planning or occupant details.
  const street=rounds.find(r=>normal(r.display)==='pilots retreat');
  if(street && postcode.toUpperCase().replace(/\s/g,'')==='TR210PB'){
    for(const number of [1,2,12]){
      const display=number+' '+street.display;
      if(!rounds.some(r=>normal(r.display)===normal(display))){
        rounds.push({display,weekday:street.weekday});
      }
    }
  }
  return rounds.map(({display,weekday})=>({
    display,postcode,weekday,uprn:'sc-'+createHash('sha256')
      .update(postcode.replace(/\s/g,'').toUpperCase()+'/'+normal(display)).digest('hex').slice(0,32),
  }));
}
async function selection(pc:string,id:string){
  const chosen=(await choices(pc)).find(c=>c.uprn===id);
  return chosen?{address:chosen.display+', St Mary’s',collections:scillyDates(chosen.weekday)}:null;
}
export const scillyAdapter:BinAdapter={
  async lookupAddresses(postcode,detail){
    if(!stMarys(postcode)) return [];
    const q=normal(detail??'');
    if(detail && q.length<2 && !/^\d$/.test(q)) return [];
    return (await choices(postcode)).filter(c=>normal(c.display).includes(q))
      .sort((a,b)=>a.display.localeCompare(b.display,'en-GB',{numeric:true}))
      .map(({display,uprn})=>({display,uprn,postcode}));
  },
  lookupSelection:selection,
  async getCollections({postcode,uprn}){return (await selection(postcode,uprn))?.collections??[];},
};
