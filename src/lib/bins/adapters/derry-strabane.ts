import type { BinAdapter } from './base';
import type { BinCollection } from '../types';
import { londonDateKey } from '../collection-time';

export const GSS_CODE = 'N09000005';
const days = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday'];

// https://recycling.derrystrabane.com/wp-content/uploads/2026/01/Bin_Calendar2026.pdf
// https://recycling.derrystrabane.com/council-confirms-christmas-bin-collection-dates/
// Only black and blue bins share this calendar. Brown rounds can differ by area.
const printed = [
  ['2026-12-14','2026-12-15','2026-12-16','2026-12-17','2026-12-18'],
  ['2026-12-21','2026-12-22','2026-12-23','2026-12-24','2026-12-19'],
  ['2026-12-28','2026-12-29','2026-12-30','2026-12-31','2027-01-02'],
];

function events(day: number, today: string) {
  const rows: BinCollection[] = [];
  const add = (date:string, blue:boolean, dateSource:BinCollection['dateSource']) => {
    if (date >= today) rows.push({date, bin_type:blue?'recycling':'general',
      ...(dateSource==='holiday'?{usualDate:blue?'2026-12-25':'2027-01-01'}:{}),
      colour:blue?'blue':'black',frequency:'fortnightly',dateSource});
  };
  printed.forEach((week,i)=>add(week[day],i===1,day===4 && i>0?'holiday':'calendar'));
  // Continue the normal alternation from the nominal week, never the moved Saturday.
  // https://recycling.derrystrabane.com/services/bin-collections/
  for (let i=0;i<6;i++) {
    const date = new Date(Date.UTC(2027,0,4+day+7*i)).toISOString().slice(0,10);
    add(date,i%2===0,'estimate');
  }
  return rows;
}

// https://recycling.derrystrabane.com/services/bin-collections/
// Some brown wheelie bins run on a different weekday. Use the resident’s
// chosen colour week even when Friday shifts across a week boundary.
// A mixed brown bin replaces the weekly caddy. Preserve the nominal
// colour week when a Friday collection moves to a different Saturday.
const services={
  '':'Black and blue bins',
  '/caddy':'Weekly brown food caddy',
  '/blue':'Brown wheelie bin on blue weeks',
  '/black':'Brown wheelie bin on black weeks',
};

export function derryOptions(postcode:string,now=new Date()) {
  const today=londonDateKey(now);
  const pc=postcode.replace(/\s/g,'').toUpperCase();
  const rounds=days.map((_,i)=>events(i,today));
  const choices=[];
  for(const [suffix,label] of Object.entries(services)){
    const wheelie=suffix==='/blue'||suffix==='/black';
    for(const [i,day] of days.entries()){
      for(const [j,brownDay] of days.entries()){
        const separate=i!==j;
        if(separate && !wheelie)continue;
        const collections=[...rounds[i]];
        if(suffix){
          const caddy=suffix==='/caddy';
          for(const event of rounds[j]){
            if(!caddy && suffix!=='/'+event.colour)continue;
            collections.push({
              date:event.date,colour:'brown',bin_type:caddy?'food':'garden',
              ...(event.usualDate?{usualDate:event.usualDate}:{}),
              frequency:caddy?'weekly':'fortnightly',
              dateSource:event.dateSource==='holiday'?'holiday':'estimate',
            });
          }
          collections.sort((a,b)=>a.date.localeCompare(b.date));
        }
        // A later, separate brown visit can outlast the main weekday.
        if(!collections.length)continue;
        const weekdayPreview=[collections.find(c=>c.colour!=='brown'),collections.find(c=>c.colour==='brown')]
          .filter((c):c is BinCollection=>!!c);
        const display=separate?day+' black and blue · '+brownDay+' '+label:suffix?day+' · '+label:day;
        const uprn='ds26-'+pc+'-'+day+suffix+(separate?'/'+brownDay:'');
        choices.push({choice:{postcode,display,uprn,weekdayPreview},collections});
      }
    }
  }
  return choices;
}

export const derryStrabaneAdapter:BinAdapter={
  async lookupAddresses(pc){return derryOptions(pc).map(o=>o.choice);},
  async lookupSelection(pc,id){
    const row=derryOptions(pc).find(o=>o.choice.uprn===id);
    return row ? {address:row.choice.display+(id.includes('/')?'':' round · Black and blue bins'),collections:row.collections} : null;
  },
  async getCollections({postcode,uprn}){
    return derryOptions(postcode).find(o=>o.choice.uprn===uprn)?.collections??[];
  },
};
