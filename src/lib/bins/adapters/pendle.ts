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

// Use the household service sequence only to identify a unique printed zone.
// A provider may report the ordinary weekday over the festive period.
const moved:Record<string,string>={
  '2026-12-21':'2026-12-19','2026-12-22':'2026-12-21','2026-12-23':'2026-12-22',
  '2026-12-24':'2026-12-23','2026-12-25':'2026-12-24','2027-01-01':'2027-01-02',
};
export function matchPendle(postcode:string,visits:BinCollection[],now:Date){
  const colours=new Set(visits.map(v=>v.colour));
  if(!['brown','grey','blue'].every(c=>colours.has(c)))return [];
  const options=pendleOptions(postcode,now).filter(o=>visits.every(v=>
    o.collections.some(r=>r.colour===v.colour && r.bin_type===v.bin_type &&
      (r.date===v.date || (Object.hasOwn(moved,v.date)&&r.date===moved[v.date])))));
  if(options.length!==1)return [];
  const [zone]=options;
  return zone.collections.map(row=>row.bin_type==='general'?{...row,notes:zone.address}:row);
}
