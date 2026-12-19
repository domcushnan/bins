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
const ordinary:Record<string,string>={Monday:'2026-12-21',Tuesday:'2026-12-22',Wednesday:'2026-12-23'};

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
      // Before the holiday moves, use the resident's second week for the
      // previous fortnight. The dates are estimates, never household checks.
      const earlier=ordinary[day];
      if(earlier && earlier>=today){
        const prior=collections.filter(c=>c.date===dates[1]);
        collections.unshift(...prior.map(c=>({...c,date:earlier,dateSource:'estimate' as const})));
      }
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
  // Only move an explicitly reported nominal date paired with the
  // previous week's visit. Do this before filtering out past services.
  const moves:Record<string,[string,string]>={
    '2026-12-28':['2026-12-21','2026-12-29'],
    '2026-12-29':['2026-12-22','2026-12-30'],
    '2026-12-30':['2026-12-23','2026-12-31'],
    '2026-12-31':['2026-12-24','2027-01-02'],
  };
  const general='general' in check?check.general:null;
  const recycling='recycling' in check?check.recycling:null;
  for(const [type,reported,other] of [['general',general,recycling],['recycling',recycling,general]] as const){
    if(!reported)continue;
    const move=moves[reported];
    if(move && (other!==move[0] || check.food!==move[0]))continue;
    const date=move?move[1]:reported;
    if(date<today)continue;
    collections.push({...base,date,bin_type:type,
      colour:type==='general'?'unknown':'blue',
      notes:type==='general'?'Black or grey lid · Rubbish':'Blue lid · Recycling',
      ...(move?{dateSource:'holiday' as const,usualDate:reported}:{})});
  }
  collections.sort((a,b)=>a.date.localeCompare(b.date));
  if(!collections.length)return rows;
  const display=matched[0]+', '+pc;
  rows.unshift({choice:{display,postcode,uprn:'en26-home-'+check.key},address:display,collections});
  return rows;
}
export const enfieldHolidays=printedOptions(enfieldHomes);
