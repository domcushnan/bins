import {createHash} from 'node:crypto';
import labels from '../../../../public/enfield-open.json';
import checks from '../enfield-checked.json';
import {londonDateKey} from '../collection-time';
import type {BinCollection} from '../types';
import {printedOptions,type Option} from './printed-options';

// https://www.enfield.gov.uk/services/rubbish-and-recycling/christmas-and-new-year-rubbish-and-recycling-collections
// Normal dates and actual dates in service order. The resident must confirm
// the complete order of their bins. No projection into the May 2027 changes.
const table=[
  ['Monday','28 Dec / 4 Jan','2026-12-29','2027-01-05'],
  ['Tuesday','29 Dec / 5 Jan','2026-12-30','2027-01-06'],
  ['Wednesday','30 Dec / 6 Jan','2026-12-31','2027-01-07'],
  ['Thursday','24 Dec / 31 Dec / 7 Jan','2026-12-24','2027-01-02','2027-01-08'],
  ['Friday','25 Dec / 1 Jan / 8 Jan','2026-12-28','2027-01-04','2027-01-09'],
];
export function enfieldOptions(postcode:string,now=new Date()){
  const today=londonDateKey(now);
  const choices:Option[]=[];
  for(const [day,usual,...dates] of table){
    for(const first of ['general','recycling']){
      const collections:BinCollection[]=[];
      const order:string[]=[];
      for(const [i,date] of dates.entries()){
        const rubbish=(first==='general')===(i%2===0);
        order.push(rubbish?'Rubbish':'Recycling');
        if(date<today)continue;
        const common={date,dateSource:'holiday' as const,frequency:'unknown' as const};
        collections.push(rubbish?{...common,bin_type:'general',colour:'unknown',notes:'Black or grey lid · Rubbish'}:
          {...common,bin_type:'recycling',colour:'blue',notes:'Blue lid · Recycling'});
        collections.push({...common,bin_type:'food',colour:'brown',notes:'Brown food bin'});
      }
      if(!collections.length)continue;
      const display=day+' · '+usual+' · '+order.join(' / ');
      const uprn='en26-'+postcode.toUpperCase().replace(/\s/g,'')+'-'+day+'-'+first;
      choices.push({choice:{display,postcode,uprn},address:display,collections});
    }
  }
  // For residents who know the weekday but not the alternating bin,
  // show only food dates shared by both versions of the timetable.
  const weekly:Option[]=[];
  for(const [day] of table){
    const pair=choices.filter(o=>o.choice.display.startsWith(day+' ·'));
    if(pair.length!==2)continue;
    const collections=pair[0].collections.filter(c=>c.bin_type==='food');
    if(!collections.length || collections.some(c=>!pair[1].collections.some(b=>b.bin_type==='food' && b.date===c.date)))continue;
    const display=day+' · Show food only';
    const uprn=pair[0].choice.uprn.replace(/-general$/,'-food');
    weekly.push({choice:{display,postcode,uprn},address:display,collections});
  }
  return [...choices,...weekly];
}
export function enfieldHomes(postcode:string,now=new Date()){
  const today=londonDateKey(now);
  const rows=enfieldOptions(postcode,now);
  if(!Object.hasOwn(checks,postcode) || today<'2026-12-19')return rows;
  const pc=postcode as keyof typeof checks;
  const check=checks[pc];
  const matched=labels[pc].filter(line=>
    createHash('sha256').update(pc+'/'+line).digest('hex').slice(0,24)===check.key);
  if(matched.length!==1)return rows;
  const collections:BinCollection[]=[];
  const base={dateSource:'calendar' as const,frequency:'unknown' as const};
  if(check.food>=today)collections.push({...base,date:check.food,bin_type:'food',colour:'brown',notes:'Brown food bin'});
  if('recycling' in check && check.recycling>=today)
    collections.push({...base,date:check.recycling,bin_type:'recycling',colour:'blue',notes:'Blue lid · Recycling'});
  // A 23/30 December Wednesday pair matches the unshifted pattern.
  // The other sample's 31 December recycling doesn't match its Monday,
  // so no recycling or inferred rotation is stored for that home.
  const moved=check.general==='2026-12-30' && 'recycling' in check && check.recycling==='2026-12-23';
  const date=moved?'2026-12-31':check.general;
  if(date>=today)collections.push({...base,date,bin_type:'general',colour:'unknown',notes:'Black or grey lid · Rubbish',
    ...(moved?{dateSource:'holiday' as const,usualDate:check.general}:{})});
  if(!collections.length)return rows;
  const display=matched[0]+', '+pc;
  rows.unshift({choice:{display,postcode,uprn:'en26-home-'+check.key},address:display,collections});
  return rows;
}
export const enfieldHolidays=printedOptions(enfieldHomes);
