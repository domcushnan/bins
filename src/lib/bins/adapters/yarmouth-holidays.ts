import {londonDateKey} from '../collection-time';
import type {BinCollection} from '../types';
import {printedOptions} from './printed-options';

// Reported timetable, not verified at the protected property checker.
// https://bincollectiondays.co.uk/great-yarmouth
// https://binday.org.uk/council/great-yarmouth
const dates=[
  ['Tuesday','22 Dec','29 Dec','2026-12-21','2026-12-29'],
  ['Wednesday','23 Dec','30 Dec','2026-12-22','2026-12-30'],
  ['Thursday','24 Dec','31 Dec','2026-12-23','2026-12-31'],
  ['Friday','25 Dec','1 Jan','2026-12-24','2027-01-02'],
];
export function yarmouthOptions(postcode:string,now=new Date()){
  const today=londonDateKey(now);
  const choices=[];
  for(const [day,a,b,first,second] of dates){
    for(const blackFirst of [true,false]){
      const collections:BinCollection[]=[];
      for(const date of [first,second]){
        if(date<today)continue;
        const common={date,dateSource:'holiday' as const,frequency:'unknown' as const};
        collections.push((first===date)===blackFirst?
          {...common,bin_type:'general',colour:'black',notes:'Black rubbish bin'}:
          {...common,bin_type:'recycling',colour:'green',notes:'Green recycling bin'});
      }
      if(!collections.length)continue;
      const display=day+' · Black '+(blackFirst?a:b)+' · Green '+(blackFirst?b:a);
      const uprn='gy26-'+postcode.toUpperCase().replace(/\s/g,'')+'-'+day+'-'+(blackFirst?'black':'green');
      choices.push({choice:{display,postcode,uprn},address:display,collections});
    }
  }
  return choices;
}
export const yarmouthHolidays=printedOptions(yarmouthOptions);
