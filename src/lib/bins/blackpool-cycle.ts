import type {BinCollection} from './types';
import {collectionDateKey} from './collection-time';

// https://www.blackpool.gov.uk/campaigns/christmas-opening-times-and-bin-collections
// https://www.blackpool.gov.uk/residents/waste-and-recycling/bin-collections/waste-changes
// The council gives an example, not one colour order for every round.
const moves:Record<string,string>={
  '2026-12-21':'2026-12-19','2026-12-22':'2026-12-21','2026-12-23':'2026-12-22',
  '2026-12-24':'2026-12-23','2026-12-25':'2026-12-24','2027-01-01':'2027-01-02',
};
const week=7*86400000;
const colours=['grey','blue','brown'] as const;
type Lid=typeof colours[number];

function normalDay(date:string){
  if(collectionDateKey(date)!==date || date<'2026-12-18' || date>'2027-03-25')return null;
  const normal=Object.keys(moves).find(day=>moves[day]===date)??date;
  if((moves[normal]??normal)!==date || ![1,2,3,4,5].includes(new Date(normal).getUTCDay()))return null;
  return Date.parse(normal);
}

function lid(c:BinCollection):Lid|null{
  if(c.bin_type==='general' && (c.colour==='grey'||c.notes==='Grey bin or red sack'))return 'grey';
  if(c.bin_type==='recycling' && (c.colour==='blue'||c.colour==='brown'))return c.colour;
  return null;
}

// Display only for residents confirming the standard three-lid service.
// Keep projections out of the provider response, saved copy and calendar feed.
export function blackpoolCycle(visits:BinCollection[],today:string):BinCollection[]{
  // A separate subscription can be collected on a different weekday.
  visits=visits.filter(v=>v.bin_type!=='garden');
  if(visits.length!==4 || visits.some(v=>v.dateSource!=='council'))return [];
  const bins=visits.filter(v=>v.bin_type!=='food').sort((a,b)=>a.date.localeCompare(b.date));
  if(bins.length!==2 || bins[0].date<today || bins.some(b=>
    visits.filter(v=>v.bin_type==='food' && v.date===b.date).length!==1))return [];
  const first=normalDay(bins[0].date),second=normalDay(bins[1].date);
  if(!first || !second || second-first!==week)return [];
  const a=lid(bins[0]),b=lid(bins[1]);
  if(!a || !b || a===b)return [];
  const third=colours.find(c=>c!==a && c!==b)!;
  const order=[a,b,third];
  const result:BinCollection[]=[];
  // Two observed weeks plus up to eleven projected weeks. Both
  // comparisons cover this span. Stop before the Easter timetable.
  for(let i=2;i<13;i++){
    const usual=new Date(first+i*week).toISOString().slice(0,10);
    if(usual>'2027-03-25')break;
    const date=moves[usual]??usual;
    const colour=order[i%3];
    result.push({date,colour,bin_type:colour==='grey'?'general':'recycling',frequency:'three-weekly',dateSource:'estimate'},
      {date,colour:'unknown',bin_type:'food',frequency:'weekly',dateSource:'estimate'});
  }
  return result;
}
