import {formatCollectionDate} from './collection-time';
import type { BinCollection } from './types';

// https://www.somerset.gov.uk/news/christmas-2026-check-your-recycling-and-rubbish-collection-ahead-of-the-break/
// A reported Tuesday may already be Monday's revised date. Never shift it twice.
const replacements: Record<string,string> = {
  '2026-12-25':'2026-12-28','2026-12-28':'2026-12-29',
  '2026-12-29':'2026-12-30','2026-12-30':'2026-12-31',
  '2026-12-31':'2027-01-02','2027-01-01':'2027-01-04',
  '2027-01-04':'2027-01-05','2027-01-05':'2027-01-06',
  '2027-01-06':'2027-01-07','2027-01-07':'2027-01-08',
  '2027-01-08':'2027-01-09',
};

// Keep this guidance out of the property feed. A normal collection day
// is needed before any replacement can be applied to a specific bin.
export function somersetChanges(today:string){
  return Object.entries(replacements).filter(([,revised])=>revised>=today);
}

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
