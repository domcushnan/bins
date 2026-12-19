import {expect,it} from 'vitest';
import {somersetDisplay,somersetOptions,somersetChanges,somersetLabel,somersetEvent} from '../somerset-notice';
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

const reported:BinCollection={date:'2027-01-06',bin_type:'general',colour:'grey',dateSource:'council',frequency:'unknown'};
it('resolves the Bridgwater ambiguity without double-moving Tuesday or changing source data',()=>{
  const q=somersetOptions(reported)!;
  expect(q.previous).toBe('2027-01-05');
  expect(somersetDisplay([reported],{[q.key]:q.previous})[0]).toMatchObject({date:'2027-01-06',dateSource:'holiday'});
  expect(somersetDisplay([reported],{[q.key]:q.listed})[0]).toMatchObject({date:'2027-01-07',dateSource:'holiday'});
  expect(somersetDisplay([reported],{[q.key]:'2026-12-31'})).toEqual([reported]);
  expect(reported.date).toBe('2027-01-06');
});
it('leaves other services alone and avoids duplicate reminders',()=>{
  const food:BinCollection={...reported,bin_type:'food'};
  const q=somersetOptions(reported)!;
  expect(somersetDisplay([food,reported,{...reported,date:q.revised}],{[q.key]:q.listed}).map(x=>x.date))
    .toEqual(['2027-01-06','2027-01-07']);
  for(const item of [{...reported,notes:'Refuse (rescheduled)'},{...reported,date:'2027-01-02'},
    {...reported,bin_type:'garden' as const},{...reported,dateSource:'holiday' as const}])expect(somersetOptions(item)).toBeNull();
});
