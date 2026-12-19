import {it,expect} from 'vitest';
import {merthyrFood,merthyrSplit} from '../merthyr-food';
import {mapEvents} from '../uk-bin-day';
import {coverageResult} from '../coverage-window';

const code='W06000024',uprn='12345678',today='2026-12-19';
const dates=[
  ['2027-01-12','Household Waste'],['2026-12-29','Household Waste'],
  ['2026-12-24','Recycling'],['2026-12-31','Recycling'],
  ['2027-01-07','Recycling'],['2027-01-14','Recycling'],
  ['2026-12-31','Garden Waste'],['2027-01-14','Garden Waste'],
].map(([date,label])=>({date,type:{label}}));
const visits=mapEvents({uprn,council:code,dates},uprn,new Date(today),code);

it('separates Tuesday refuse from Thursday recycling without moving caddies or adding garden visits',()=>{
  expect(visits).toHaveLength(6);
  expect(merthyrSplit(visits.slice().reverse(),today)).toEqual({general:'2026-12-29',recycling:'2026-12-24'});
  expect(merthyrSplit(visits,'2026-12-30')).toEqual({general:'2027-01-12',recycling:'2026-12-31'});
  expect(merthyrFood(visits,today).map(c=>c.date)).toEqual(['2026-12-24','2026-12-31','2027-01-07','2027-01-14']);
  expect(merthyrSplit(visits,'2027-01-13')).toBeNull();
  expect(merthyrSplit(visits.map(c=>({...c,dateSource:'estimate'})),today)).toBeNull();
});
it('distinguishes separate weekdays from different weeks on the same weekday',()=>{
  expect(merthyrSplit(visits.map(c=>c.bin_type==='general'?{...c,date:'2026-12-31'}:c),today)).toBeNull();
  expect(coverageResult(code,'verified','2027-01-13')).toBe('verified');
  expect(coverageResult(code,'verified','2027-01-14')).toBe('pending');
});
