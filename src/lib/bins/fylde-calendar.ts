import {collectionDateKey,daysBetween} from './collection-time';
import {fyldePublishedDates,fyldeWeekdays} from './fylde-holidays';
import type {BinCollection} from './types';

// The holiday table lists actual dates. A provider visit is never shifted twice.
// https://new.fylde.gov.uk/fylde-council-christmas-2026-arrangements/
const start='2026-12-19',end='2027-01-02';
const festiveDays=new Set(fyldeWeekdays.flatMap(day=>fyldePublishedDates(day,start).map(row=>row.date)));

export function fyldeCalendar(groups:Record<string,{dates:string[]}>,today:string):BinCollection[]{
  const events:BinCollection[]=[];
  // The sample includes an extra mixed date coinciding with refuse. Show
  // the blue and brown bins only where both recycling services agree.
  const paper=new Set(groups.paper?.dates);
  for(const [service,group] of Object.entries(groups)){
    for(const date of new Set(group.dates)){
      if(collectionDateKey(date)!==date || daysBetween(today,date)>1096)return [];
      // The organic series starts months after the weekly food service.
      // It cannot establish the next food pickup or a garden subscription.
      if(date<today || service==='bio'||service==='paper')continue;
      const bin_type=service==='residualWaste'?'general':service==='reusableMaterials'?'recycling':
        service==='hedgeTreeTrimming'?'garden':null;
      if(!bin_type)return [];
      if(bin_type==='recycling' && !paper.has(date))continue;
      if(date>=start && date<=end && (bin_type==='garden'||!festiveDays.has(date)))continue;
      events.push({bin_type,date,colour:bin_type==='general'?'grey':bin_type==='garden'?'green':'blue',
        dateSource:'calendar',frequency:'unknown'});
    }
  }
  if(!events.some(e=>e.bin_type!=='garden'))return [];
  return events.sort((a,b)=>a.date.localeCompare(b.date));
}

// https://new.fylde.gov.uk/tag/bins/ describes same-day weekly caddies.
// Only use listed refuse/recycling visits after the resident confirms that
// their own weekly service has started. Do not infer a date from garden waste.
export function fyldeFoodReminders(rows:BinCollection[],today:string):BinCollection[]{
  if(rows.some(c=>c.bin_type==='food' && c.date>=today))return [];
  const days=new Set(rows.filter(c=>c.dateSource==='calendar' && c.date>=today &&
    (c.bin_type==='general'||c.bin_type==='recycling')).map(c=>c.date));
  return [...days].sort().map(date=>({
    date,bin_type:'food',colour:'light grey',dateSource:'estimate',frequency:'unknown',
    standardContainers:[{kind:'caddy',colour:'light grey',contents:'Food waste'}]
  }));
}
