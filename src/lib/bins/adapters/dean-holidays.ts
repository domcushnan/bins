import {createHash} from 'node:crypto';
import labels from '../../../../public/dean-open.json';
import checks from '../dean-checked.json';
import {londonDateKey} from '../collection-time';
import type {BinCollection} from '../types';
import {printedOptions,type Option} from './printed-options';

// https://fdean.gov.uk/binday November 2026 revision. Both Friday recycling
// rounds land on the same Saturday. Friday food is unspecified.
// Weekly food and recycling share the ordinary day (district leaflet p2).
// https://www.fdean.gov.uk/media/t1sjejfu/leaflet-8p-fod-instructional-leaflet-april-2026.pdf
// https://www.fdean.gov.uk/media/42yin2pg/waste-and-recycling-policy-2026.pdf
const timetable=[
  ['Monday','2026-12-21','2026-12-28','2026-12-21','2026-12-28'],
  ['Tuesday','2026-12-22','2026-12-29','2026-12-22','2026-12-29'],
  ['Wednesday','2026-12-23','2026-12-30','2026-12-23','2026-12-30'],
  ['Thursday','2026-12-24','2026-12-31','2026-12-24','2026-12-31'],
  ['Friday','2026-12-25','2027-01-01','2026-12-28','2027-01-02'],
];
export const deanEnd='2027-01-02';
const label=new Intl.DateTimeFormat('en-GB',{day:'numeric',month:'short',timeZone:'UTC'});
export function deanOptions(postcode:string,now=new Date()){
  const today=londonDateKey(now);
  const choices:Option[]=[];
  const weekly:Option[]=[];
  for(const [day,a,b,first,second] of timetable){
    const recycling=day==='Friday'?[second]:[first,second];
    for(const [normal,refuse] of [[a,first],[b,second],['weekly-'+a,'']]){
      const collections:BinCollection[]=[];
      const common={dateSource:'holiday' as const,frequency:'unknown' as const};
      for(const date of recycling){
        if(date<today)continue;
        collections.push({...common,date,bin_type:'recycling',colour:'green',notes:'Two green boxes and blue bag'});
        if(day!=='Friday')collections.push({...common,date,bin_type:'food',colour:'black',notes:'Black outdoor food caddy'});
      }
      if(refuse>=today)collections.push({...common,date:refuse,bin_type:'general',colour:'black',notes:'Black rubbish bin'});
      if(!collections.length)continue;
      collections.sort((x,y)=>x.date.localeCompare(y.date));
      const display=refuse ? day+' · Black bin normally due '+label.format(new Date(normal))
        : day+(day==='Friday'?' · Show recycling only':' · Show recycling and food only');
      const uprn='fd26-'+postcode.toUpperCase().replace(/\s/g,'')+'-'+normal;
      (refuse?choices:weekly).push({choice:{display,postcode,uprn},address:display,collections});
    }
  }
  // Match only the household checked against the printed round. Neither
  // the postcode nor the weekday is sufficient for another property.
  const pc=postcode as keyof typeof checks;
  const check=Object.hasOwn(checks,pc)?checks[pc]:null;
  if(check && today>='2026-12-19' && today<=check.date){
    const matched=labels[pc].filter(line=>
      createHash('sha256').update(pc+'/'+line).digest('hex').slice(0,24)===check.key);
    const round=choices.find(r=>r.choice.uprn.endsWith('-'+check.date));
    if(round && matched.length===1){
      const display=matched[0]+', '+pc;
      const collections=round.collections.map(c=>c.date===check.date?{...c,dateSource:'calendar' as const}:c);
      choices.unshift({choice:{postcode,display,uprn:'fd26-home-'+check.key},address:display,collections});
    }
  }
  return [...choices,...weekly];
}
export const deanHolidays=printedOptions(deanOptions);
