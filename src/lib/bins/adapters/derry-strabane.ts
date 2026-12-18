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

export function derryOptions(postcode:string,now=new Date()) {
  const today=londonDateKey(now);
  return days.map((display,i)=>({
    choice:{postcode,display,uprn:'ds26-'+postcode.replace(/\s/g,'').toUpperCase()+'-'+display},
    collections:events(i,today),
  })).filter(o=>o.collections.length);
}

export const derryStrabaneAdapter:BinAdapter={
  async lookupAddresses(pc){return derryOptions(pc).map(o=>o.choice);},
  async lookupSelection(pc,id){
    const row=derryOptions(pc).find(o=>o.choice.uprn===id);
    return row ? {address:row.choice.display+' round · Black and blue bins',collections:row.collections} : null;
  },
  async getCollections({postcode,uprn}){
    return derryOptions(postcode).find(o=>o.choice.uprn===uprn)?.collections??[];
  },
};
