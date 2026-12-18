import type { BinAdapter } from './base';
import type { BinCollection } from '../types';
import { formatCollectionDate, londonDateKey } from '../collection-time';
import calendar from './pendle-calendar.json';

// https://www.pendle.gov.uk/downloads/download/3061/recycling_calendars
// PDFs 10137–10146, Dec 2026 to Nov 2027. MMDD then grey, brown or
// paper bin. '+' marks a separate subscriber garden collection.
// https://www.pendle.gov.uk/foodwaste confirms food on the same day.
const days=['Monday','Tuesday','Wednesday','Thursday','Friday'];
const bins={G:'Grey refuse',B:'Brown recycling',P:'Blue paper bin'};
const colours={G:'grey',B:'brown',P:'blue'};
export function pendleOptions(postcode:string,now=new Date()){
  const today=londonDateKey(now);
  if(today<'2026-12-18'||today>'2027-11-30')return [];
  return Object.entries(calendar).flatMap(([zone,cells])=>{
    const day=days[(Number(zone)-1)%5];
    const name=day+' · Zone '+zone;
    const collections:BinCollection[]=[];
    let previous='';
    for(const cell of cells.split(' ')){
      const date=(cell.startsWith('12')?'2026':'2027')+'-'+cell.slice(0,2)+'-'+cell.slice(2,4);
      const bin=cell[4] as keyof typeof bins;
      if(date<today){
        previous=bins[bin]+' on '+formatCollectionDate(date).replace(day+' ','');
        continue;
      }
      const base={date,dateSource:'calendar'} as const;
      collections.push({...base,colour:colours[bin],bin_type:bin==='G'?'general':'recycling',
        frequency:bin==='G'?'fortnightly':'unknown'});
      collections.push({...base,colour:'unknown',bin_type:'food',frequency:'weekly'});
      if(cell.endsWith('+')) collections.push({...base,colour:'green',bin_type:'garden',
        frequency:'fortnightly',notes:'Subscribers only'});
    }
    if(!collections.length)return [];
    const uprn=['pd27',postcode.toUpperCase().replace(/\s/g,''),zone].join('-');
    return [{choice:{postcode,uprn,display:name+' · '+previous},address:name+' calendar',collections}];
  });
}

export const pendleAdapter:BinAdapter={
  async lookupAddresses(pc){return pendleOptions(pc).map(o=>o.choice);},
  async lookupSelection(pc,id){
    const row=pendleOptions(pc).find(o=>o.choice.uprn===id);
    return row?{address:row.address,collections:row.collections}:null;
  },
  async getCollections({postcode,uprn}){
    return pendleOptions(postcode).find(o=>o.choice.uprn===uprn)?.collections??[];
  },
};
