import type { BinCollection } from './types';

// https://www.somerset.gov.uk/news/christmas-2026-check-your-recycling-and-rubbish-collection-ahead-of-the-break/
// A reported Tuesday may already be Monday's revised date. Never shift it twice.
const replacements: Record<string,string> = {
  '2026-12-25':'Monday 28 December','2026-12-28':'Tuesday 29 December',
  '2026-12-29':'Wednesday 30 December','2026-12-30':'Thursday 31 December',
  '2026-12-31':'Saturday 2 January','2027-01-01':'Monday 4 January',
  '2027-01-04':'Tuesday 5 January','2027-01-05':'Wednesday 6 January',
  '2027-01-06':'Thursday 7 January','2027-01-07':'Friday 8 January',
  '2027-01-08':'Saturday 9 January',
};

export function somersetLabel(c: BinCollection, label: string): string {
  if (c.bin_type==='garden' && c.date>='2026-12-25' && c.date<='2027-01-08')
    return label+' · Service paused until 9 January';
  if (!['food','general','recycling'].includes(c.bin_type)) return label;
  if (c.dateSource==='holiday') return label+' · Holiday timetable';
  if (c.notes?.endsWith('(rescheduled)')) return label+' · Rescheduled';
  const revised = replacements[c.date];
  return revised ? label+' · If this is your usual day, put out on '+revised+' by 6am' : label;
}

// Only these two closures are unambiguous. Other weekdays can themselves
// be replacements, and the feed doesn't always provide the original date.
export function somersetEvent(c: BinCollection): BinCollection | null {
  if (c.bin_type==='garden' && c.date>='2026-12-25' && c.date<='2027-01-08') return null;
  if (!['food','general','recycling'].includes(c.bin_type)) return c;
  const date = c.date==='2026-12-25' ? '2026-12-28' : c.date==='2027-01-01' ? '2027-01-04' : null;
  return date ? {...c,date,dateSource:'holiday'} : c;
}
