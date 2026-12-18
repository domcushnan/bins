import {expect,it} from 'vitest';
import {somersetChanges,somersetLabel,somersetEvent} from '../somerset-notice';
import type {BinCollection} from '../types';

it('keeps revised Somerset dates until the replacement day, including across New Year',()=>{
  expect(somersetChanges('2026-12-18')).toHaveLength(11);
  expect(somersetChanges('2026-12-28')[0]).toEqual(['2026-12-25','2026-12-28']);
  expect(somersetChanges('2027-01-02')[0]).toEqual(['2026-12-31','2027-01-02']);
  expect(somersetChanges('2027-01-09')).toEqual([['2027-01-08','2027-01-09']]);
  expect(somersetChanges('2027-01-10')).toEqual([]);
});

it('does not transform an ambiguous date twice or promote a timetable to a household visit',()=>{
  const item:BinCollection={date:'2026-12-25',bin_type:'general',colour:'grey',frequency:'unknown'};
  const moved=somersetEvent(item)!;
  expect(moved.date).toBe('2026-12-28');
  expect(somersetEvent(moved)).toEqual(moved);
  expect(somersetLabel(moved,'Refuse')).toBe('Refuse · Holiday timetable');
  expect(somersetLabel({...item,date:'2026-12-31'},'Refuse')).toContain('Saturday 2 January');
  expect(somersetEvent({...item,bin_type:'garden',date:'2026-12-31'})).toBeNull();
});
