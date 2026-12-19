import {expect,it} from 'vitest';
import {gatesheadDates} from '../gateshead-holidays';
import {friendlyError} from '../client';
import {standardContainers} from '../containers';
import {collectionLabel} from '../collection-label';
import type {BinCollection} from '../types';

it('offers holiday help after provider failure without treating invalid selections as outages',()=>{
  expect(friendlyError('map_unavailable').providerUnavailable).toBe(true);
  expect(friendlyError('invalid_request').providerUnavailable).toBeUndefined();
  expect(friendlyError('map_handoff').missingDates).toBe(true);
});
it('uses the chosen bin phase before removing elapsed Gateshead visits',()=>{
  const today='2026-12-19';
  const rows=gatesheadDates('Friday','general',today);
  expect(rows).toEqual([
    {date:'2026-12-27',usual:'2026-12-25',recycling:false},
    {date:'2027-01-02',usual:'2027-01-01',recycling:true},
  ]);
  expect(gatesheadDates('Friday','general','2026-12-28')).toEqual(rows.slice(1));
  expect(gatesheadDates('Friday','recycling','2027-01-02')[0].recycling).toBe(false);
  expect(gatesheadDates('Friday','general','2027-01-03')).toEqual([]);
  expect(gatesheadDates('Friday','',today)).toEqual([]);
  expect(gatesheadDates('Sunday','general',today)).toEqual([]);
  expect(gatesheadDates('Monday','general',today).map(r=>r.date)).toEqual(['2026-12-21']);
  expect(gatesheadDates('Tuesday','recycling',today).map(r=>r.date)).toEqual(['2026-12-22','2026-12-29']);
  expect(gatesheadDates('Wednesday','general',today).map(r=>r.date)).toEqual(['2026-12-23','2026-12-30']);
  expect(gatesheadDates('Thursday','general',today).map(r=>r.date)).toEqual(['2026-12-24','2026-12-31']);
});
it('uses blue only for confirmed Gateshead recycling service labels',()=>{
  const event:BinCollection={date:'2027-01-02',bin_type:'recycling',colour:'unknown',dateSource:'council',frequency:'unknown'};
  expect(collectionLabel('E08000037',event)).toBe('Blue recycling bin');
  expect(standardContainers('E08000037',event)[0].colour).toBe('blue');
  expect(standardContainers('E08000037',{...event,bin_type:'general'})).toEqual([]);
});
