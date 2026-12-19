import { formatCollectionDate, londonDateKey } from './collection-time';
import type { BinCollection } from './types';

// Published household changes, not property lookups.
// https://www.denbighshire.gov.uk/en/bins-and-recycling/bin-collections.aspx
// https://www.bridgend.gov.uk/residents/recycling-and-waste/bank-holiday-collections/
export const roundDays=['Monday','Tuesday','Wednesday','Thursday','Friday'];
export const roundCodes=['W06000004','W06000013','W06000023'];
// https://en.powys.gov.uk/article/23849/Christmas-recycling-and-waste-collections-confirmed
// https://en.powys.gov.uk/article/20600/Bin-collection-days-changing-in-March
const powys=['2026-12-21','2026-12-22','2026-12-23','2026-12-24','2026-12-27',
  '2026-12-28','2026-12-29','2026-12-30','2026-12-31'];
const den=['2026-12-19','2026-12-21','2026-12-22','2026-12-23','2026-12-24',
  '2026-12-28','2026-12-29','2026-12-30','2026-12-31','2027-01-02'];
const bridgend=['','','','2026-12-24','2026-12-27',
  '2026-12-28','2026-12-29','2026-12-30','2026-12-31','2027-01-03'];

export function weeklyRounds(code:string,day:number,now:Date) {
  const today=londonDateKey(now);
  if (!roundCodes.includes(code) || !roundDays[day] || today<'2026-12-18' || today>'2027-01-31') return [];
  const published=code==='W06000023'?powys:code==='W06000004'?den:bridgend;
  const rows=[];
  // Index by normal week so the early and late collections never move the cycle.
  for (let week=-5;week<=11;week++) {
    const usual=new Date(Date.UTC(2026,11,21+day+7*week)).toISOString().slice(0,10);
    const confirmed=published[week*5+day];
    // Keep the normal week for cycle arithmetic even when the exact date is unknown.
    const split=code==='W06000023' && usual==='2027-01-01';
    rows.push({week,date:confirmed||usual,confirmed:!!confirmed,split});
  }
  return rows;
}

export function refuseChoices(code:string,day:number,now:Date) {
  const denbighshire=code==='W06000004';
  const isPowys=code==='W06000023';
  const past=weeklyRounds(code,day,now).filter(r=>r.date<londonDateKey(now));
  if(!past.length) return [];
  const choices=past.slice(denbighshire?-4:isPowys?-3:-2).reverse().map(r=>({
    value:r.date,label:r.split?'Refuse · New Year weekend (2 or 3 January)':(isPowys?'Refuse · ':denbighshire?'Wheelie bin · ':'Refuse bags · ')+formatCollectionDate(r.date),
  }));
  if(denbighshire) choices.push({value:'weekly',label:'Weekly black reusable bag or pink sack'});
  return choices;
}

export function roundCollections(code:string,day:number,refuse:string,now:Date):BinCollection[] {
  const rows=weeklyRounds(code,day,now);
  if(refuse && !refuseChoices(code,day,now).some(o=>o.value===refuse)) return [];
  const period=code==='W06000023'?3:code==='W06000004'?4:2;
  const last=rows.find(r=>r.date===refuse);
  const visits:BinCollection[]=[];
  for(const row of rows.filter(r=>!r.split && r.date>=londonDateKey(now)).slice(0,6)){
    const add=(bin_type:BinCollection['bin_type'],frequency:BinCollection['frequency'])=>{
      visits.push({date:row.date,bin_type,frequency,colour:bin_type!=='food'?'unknown':
        code==='W06000023'?'green':code==='W06000013'?'brown':'unknown',
        dateSource:row.confirmed && !(period===3 && bin_type==='general')?'holiday':'estimate'});
    };
    add('recycling','weekly');
    add('food','weekly');
    if (refuse==='weekly') add('general','weekly');
    else if(last && (row.week-last.week)%period===0) add('general',period===2?'fortnightly':period===3?'three-weekly':'unknown');
  }
  return visits;
}

// Optional weekly kerbside reminders only. Use the second published date
// in the same weekday column. Never infer an extra refuse collection.
export function bridgendNextWeek(events:BinCollection[],today:string):BinCollection[]{
  const recycling=events.filter(c=>c.bin_type==='recycling');
  if(recycling.length!==1)return [];
  const first=recycling[0];
  if(first.date<today || (first.dateSource!=='council' && first.dateSource!=='holiday'))return [];
  const i=['2026-12-21','2026-12-22','2026-12-23',bridgend[3],bridgend[4]].indexOf(first.date);
  if(i<0)return [];
  const date=bridgend[i+5];
  const reminders:BinCollection[]=[{
    bin_type:'recycling',colour:'unknown',frequency:'weekly',dateSource:'calendar',date,
    notes:'Recycling · Holiday reminder',
  }];
  // An explicit food service can run separately. Never supplement it.
  const food=events.filter(c=>c.bin_type==='food');
  if(food.length===1 && food[0].date===first.date && food[0].dateSource==='calendar'
    && food[0].notes==='Food caddy (kerbside reminder)'){
    reminders.push({...food[0],date,notes:'Brown food caddy · Holiday reminder'});
  }
  return reminders;
}
