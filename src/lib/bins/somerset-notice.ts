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
