import type {BinCollection} from './types';

const types=['general','recycling'] as const;
export type NewYearService=typeof types[number];

// The Meadows sample listed the same fortnightly service on both days.
// Neither date is safe to advertise as a separate visit. Check the pair
// before dropping past rows, including when reopening a saved calendar.
export function nottinghamDates(rows:BinCollection[],today:string,saved:NewYearService[]=[]){
  const conflicts=types.filter(type=>saved.includes(type) ||
    ['2027-01-01','2027-01-02'].every(date=>rows.some(r=>
      r.bin_type===type && r.date===date && r.dateSource==='calendar')));
  const collections=rows.filter(r=>r.date>=today && !(r.dateSource==='calendar' &&
    (r.date==='2027-01-01'||r.date==='2027-01-02') && conflicts.some(type=>type===r.bin_type)));
  return conflicts.length && today<='2027-01-02'?{collections,newYearConflict:conflicts}:{collections};
}
