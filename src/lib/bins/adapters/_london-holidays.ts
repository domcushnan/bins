import type {BinCollection} from '../types';

// Keys are normal round dates. Apply each move once, even when its new date
// is itself the regular day of another round.
// https://lewisham.gov.uk/myservices/recycling-and-rubbish/your-bins/collection
export const lewishamDays:Record<string,string>={
  '2026-12-21':'2026-12-19','2026-12-22':'2026-12-21','2026-12-23':'2026-12-22',
  '2026-12-24':'2026-12-23','2026-12-25':'2026-12-24','2026-12-28':'2026-12-28',
  '2026-12-29':'2026-12-29','2026-12-30':'2026-12-30','2026-12-31':'2026-12-31',
  '2027-01-01':'2027-01-02',
};
// https://pre.hillingdon.gov.uk/rubbish-recycling/bank-holiday-collections
export const hillingdonDays:Record<string,string>={
  '2026-12-25':'2026-12-28','2026-12-28':'2026-12-29','2026-12-29':'2026-12-30',
  '2026-12-30':'2026-12-31','2026-12-31':'2027-01-02','2027-01-01':'2027-01-04',
  '2027-01-04':'2027-01-05','2027-01-05':'2027-01-06','2027-01-06':'2027-01-07',
  '2027-01-07':'2027-01-08','2027-01-08':'2027-01-09',
};
// https://www.royalgreenwich.gov.uk/recycling-and-rubbish/bins-and-collections/bank-holiday-collection-dates
const greenwichDays:Record<string,string>={
  '2027-01-01':'2027-01-04','2027-01-04':'2027-01-05','2027-01-05':'2027-01-06',
  '2027-01-06':'2027-01-07','2027-01-07':'2027-01-08','2027-01-08':'2027-01-09',
  '2026-12-21':'2026-12-21','2026-12-22':'2026-12-22','2026-12-23':'2026-12-23',
  '2026-12-24':'2026-12-24','2026-12-25':'2026-12-29','2026-12-28':'2026-12-30',
  '2026-12-29':'2026-12-31','2026-12-30':'2027-01-02','2026-12-31':'2027-01-03',
  '2027-01-11':'2027-01-11',
};
// Grey cells on p.3, December/January, of both 2026 black-top calendars.
// https://www.royalgreenwich.gov.uk/recycling-and-rubbish/bins-and-collections/black-top-bin-collections
function blackWeek(day:string){
  if(day>='2026-12-14' && day<='2026-12-18') return 'Week A';
  if(day>='2026-12-21' && day<='2026-12-25') return 'Week B';
  if(day>='2026-12-28' && day<='2027-01-01') return 'Week A';
  return null;
}
export function greenwichDates(weekday:number,cycle:string,today:string):BinCollection[]{
  if(!['Weekly','Week A','Week B'].includes(cycle)||weekday<1||weekday>5) return [];
  const out:BinCollection[]=[];
  // Include a normal day just past if the festive table shifts it forward.
  for(let offset=-4;offset<=25;offset++){
    const dt=new Date(Date.parse(today)+offset*86400000);
    if(dt.getUTCDay()!==weekday) continue;
    const normal=dt.toISOString().slice(0,10);
    const date=greenwichDays[normal]??normal;
    if(date<today) continue;
    const published=!!greenwichDays[normal];
    if(!published && out.length) break;
    const dateSource=published?'holiday':'estimate';
    out.push({date,bin_type:'recycling',colour:'blue',frequency:'weekly',dateSource},
      {date,bin_type:'food',colour:'green',frequency:'weekly',dateSource});
    if(cycle==='Weekly' || blackWeek(normal)===cycle){
      out.push({date,bin_type:'general',colour:'black',frequency:cycle==='Weekly'?'weekly':'fortnightly',
        dateSource:cycle==='Weekly'?dateSource:'calendar'});
    }
  }
  return out;
}
