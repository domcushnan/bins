import {formatCollectionDate} from './collection-time';
import type { BinCollection } from './types';

// https://www.somerset.gov.uk/news/christmas-2026-check-your-recycling-and-rubbish-collection-ahead-of-the-break/
import {replacements} from './festive-shifts';
export {festiveChanges as somersetChanges} from './festive-shifts';

export function somersetLabel(c: BinCollection, label: string): string {
  if (c.bin_type==='garden' && c.date>='2026-12-25' && c.date<='2027-01-08')
    return label+' · Service paused until 9 January';
  if (!['food','general','recycling'].includes(c.bin_type)) return label;
  if (c.dateSource==='holiday') return label+' · Holiday timetable';
  if (c.notes?.endsWith('(rescheduled)')) return label+' · Rescheduled';
  const revised = replacements[c.date];
  return revised ? label+' · If this is your usual day, put out on '+formatCollectionDate(revised)+' by 6am' : label;
}

// Only these two closures are unambiguous. Other weekdays can themselves
// be replacements, and the feed doesn't always provide the original date.
export function somersetEvent(c: BinCollection): BinCollection | null {
  if (c.bin_type==='garden' && c.date>='2026-12-25' && c.date<='2027-01-08') return null;
  if (!['food','general','recycling'].includes(c.bin_type)) return c;
  const date = c.date==='2026-12-25' || c.date==='2027-01-01' ? replacements[c.date] : null;
  return date ? {...c,date,dateSource:'holiday'} : c;
}

// A date such as 6 January could be a revised Tuesday or an ordinary
// Wednesday. Resolve only the specific service the resident recognises.
export function somersetOptions(c:BinCollection){
  if (!['general','food','recycling'].includes(c.bin_type) || c.dateSource!=='council' ||
      c.notes?.endsWith('(rescheduled)') || !Object.hasOwn(replacements,c.date)) return null;
  const previous=Object.keys(replacements).find(day=>replacements[day]===c.date);
  if(!previous)return null;
  return {key:c.bin_type+'/'+c.date, previous, listed:c.date, revised:replacements[c.date]};
}

export function somersetDisplay(rows:BinCollection[], answers:Record<string,string>){
  const seen=new Set<string>();
  return rows.map(c=>{
    const choice=somersetOptions(c);
    if (!choice) return c;
    const usual=answers[choice.key];
    if (usual!==choice.previous && usual!==choice.listed) return c;
    return {...c,date:replacements[usual],dateSource:'holiday' as const};
  }).filter(c=>{
    const key=c.date+'/'+c.bin_type;
    if(seen.has(key))return false;
    seen.add(key);
    return true;
  });
}
