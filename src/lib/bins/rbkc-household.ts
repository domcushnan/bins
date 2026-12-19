import buildings from '../../../public/rbkc-squares.json';
import {collectionDateKey} from './collection-time';

// https://www.rbkc.gov.uk/waste-and-recycling/bin-collections/household-rubbish-and-recycling
// Use confirmed weekdays or a selected building’s local guide, never garden areas.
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

// Residents' guides give rubbish weekdays only. Neither a garden area nor
// a postcode identifies a household's recycling or food arrangements.
const guides={
  'Cheniston Gardens':{days:['Tuesday','Friday'],url:'https://www.chenistongardens.org.uk/noticeboard/' },
  'Earl’s Court Square':{days:['Monday','Thursday'],url:'https://ecsra.co.uk/local-links/useful-numbers/'},
  'Ovington Square':{days:['Tuesday','Friday'],url:'https://www.ovingtongarden.com/useful-information'},
};
export function squareChoices(postcode:string){
  if(!Object.hasOwn(buildings,postcode))return [];
  return buildings[postcode as keyof typeof buildings].flatMap(([number,street])=>
    Object.hasOwn(guides,street)?[{label:number+' '+street,street,...guides[street as keyof typeof guides]}]:[]);
}

export function householdVisits(rubbish:string[],recycling:string[],today:string){
  const main=rbkcHousehold(rubbish,today);
  const mixed=rbkcHousehold(recycling,today);
  const dates=new Map([...main,...mixed].map(row=>[row.date,row]));
  return [...dates.values()].sort((a,b)=>a.date.localeCompare(b.date)).map(row=>({
    ...row,
    rubbish:!row.closed && main.some(r=>r.date===row.date),
    recycling:!row.closed && mixed.some(r=>r.date===row.date),
  }));
}
