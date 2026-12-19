import southHams from './south-hams-checked.json';
import {lastBagDate,lastBlackDate} from './uplands-bags';
import rother from './rother-checked.json';

// A complete sample needs both visits at the same home. Food reminders
// and later holiday projections cannot extend this cutoff.
const visits=Object.values(southHams).map(r=>r.refuse?[r.recycling,r.refuse].sort():[r.recycling]);
const lastPair=visits.filter(v=>v.length===2).map(v=>v[0]).sort().at(-1)??'';
const lastVisit=visits.flat().sort().at(-1)??'';

// Last published day across the checked samples in each time-limited area.
// Individual lookups can run out earlier and filter their dates separately.
export const checkedThrough:Record<string,string>={
    E07000219:'2027-09-30',
    N09000004:'2027-12-31', N09000005:'2027-02-12', E09000001:'2027-12-31',
    E09000013:'2026-12-27', // Last checked property date before postcode estimates
    W06000024:'2027-01-13', // Last sample with both waste and recycling still upcoming
    E06000017:'2027-03-31',
    E07000122:'2027-11-26',
    E07000117:'2027-03-25', E07000137:'2027-03-25', E06000006:'2027-03-25',
    E07000123:'2027-03-25',
    E07000140:'2026-12-24', // last day with the two confirmed Friday anchors
    E07000064:Object.values(rother).map(row=>row.events.map(([day])=>day).sort()[0]).sort().at(-1)!,
    E06000053:'2027-01-04',
    S12000036:'2026-12-23',
    E07000181:'2027-03-31',
    E07000080:'2027-01-02',
    E08000030:'2027-01-15',
    E09000010:'2027-01-09',
    E07000044:'2027-01-16',
    E07000145:'2027-01-02',
    E07000045:'2027-03-31', W06000011:lastBagDate, E07000079:'2027-01-14', E06000046:'2027-03-25',
    E09000020:'2027-03-31', E07000119:'2027-03-25', E07000038:'2027-01-15', E06000060:'2027-01-16', N09000008:'2027-01-15', N09000010:'2027-04-22', E07000202:'2027-01-14', E06000008:'2027-05-31', E06000051:'2027-03-17',
  };

export function withinCoverageWindow(code:string,today:string){
  return !Object.hasOwn(checkedThrough,code) || today<=checkedThrough[code];
}

export function coverageResult(code:string,result:string,today:string){
  if(code==='E09000010' && result==='partial' && today>'2026-12-31' && withinCoverageWindow(code,today))return 'calendar';
  if(code==='E07000079' && result==='verified' && today>'2026-12-30' && withinCoverageWindow(code,today))return 'partial';
  if(code==='E07000181' && result==='verified' && today>'2027-03-23' && withinCoverageWindow(code,today)){
    return today<='2027-03-30'?'partial':'calendar';
  }
  if(code==='E07000080' && result==='verified' && today>'2026-12-28' && withinCoverageWindow(code,today))return 'calendar';
  // The two Island homes alternate opposite Wednesdays. After the last
  // cross-check, only resident-selected estimates are available.
  if(code==='E06000046' && result==='verified' && today>'2027-02-03' && withinCoverageWindow(code,today)){
    return today<='2027-02-10'?'partial':'estimates';
  }
  // After Larne's final blue and brown visits, only partial schedules remain.
  if(code==='N09000008' && result==='verified' && today>'2027-01-06' && withinCoverageWindow(code,today))return 'partial';
  // Only the pink collection remains after the black and green bag visit.
  if(code==='W06000011' && result==='verified' && today>lastBlackDate && withinCoverageWindow(code,today))return 'partial';
  // Other printed calendars outlast the checked Teignbridge rounds.
  if(code==='E07000045' && result==='verified' && today>'2027-03-23' && withinCoverageWindow(code,today)){
    return today==='2027-03-24'?'partial':'calendar';
  }
  if(code==='E07000044' && result==='verified' && today>lastPair && withinCoverageWindow(code,today))
    return today<=lastVisit?'partial':'calendar';
  // Both checked Pendle zones need a brown, blue and grey visit to match.
  // The last blue in the later zone is 12 November.
  if(code==='E07000122' && result==='verified' && today>'2027-11-12' && withinCoverageWindow(code,today))return 'calendar';
  // The final mapped Wednesday retains both service types until 22 September.
  // Thursday has a printed calendar but no confirmed street assignment here.
  if(code==='E07000219' && result==='verified' && today>'2027-09-22' && withinCoverageWindow(code,today))
    return today==='2027-09-30'?'calendar':'partial';
  if(code==='E07000219' && !withinCoverageWindow(code,today))return 'pending';
  if(withinCoverageWindow(code,today))return result;
  if(code==='E07000064'||code==='E07000140')return 'partial';
  if(code==='E06000053')return 'estimates';
  // The household feed continues after the last checked glass date.
  if(code==='S12000036'||code==='W06000024'||code==='E09000013')return 'pending';
  // The Friday calendars outlast the verified Thursday property mapping by one day.
  if(code==='N09000010' && today==='2027-04-23')return 'calendar';
  return 'unresolved';
}
