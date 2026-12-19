import {collectionDateKey} from './collection-time';

// https://www.rbkc.gov.uk/waste-and-recycling/bin-collections/household-rubbish-and-recycling
// The resident supplies both days. Garden street areas have no bearing on them.
export const rbkcWeekdays=['Sunday','Monday','Tuesday','Wednesday','Thursday','Friday','Saturday'];
const closures=new Map([
  ['2026-12-25','Christmas Day'],['2027-01-01','New Year’s Day'],['2027-03-26','Good Friday'],
]);
export function rbkcHousehold(days:string[],today:string){
  if(days.length!==2 || new Set(days).size!==2 || !days.every(d=>rbkcWeekdays.includes(d)) ||
    collectionDateKey(today)!==today || today<'2026-12-19' || today>'2027-03-31')return [];
  const rows=[];
  for(let i=0;i<21;i++){
    const d=new Date(Date.parse(today)+i*86400000);
    const date=d.toISOString().slice(0,10);
    if(date>'2027-03-31')break;
    if(days.includes(rbkcWeekdays[d.getUTCDay()]))rows.push({date,closed:closures.get(date)});
  }
  return rows;
}
