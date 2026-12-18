import {it,expect} from 'vitest';
import {ribbleDay} from '../adapters/ribble-valley';

it('uses the revised Ribble Valley dates and replaces festive garden rounds',()=>{
  expect(ribbleDay('2026-12-24',false,false).map(c=>[c.date,c.colour])).toEqual([
    ['2026-12-23','burgundy'],['2026-12-23','blue'],
  ]);
  expect(ribbleDay('2027-01-01',true,false)[0].date).toBe('2027-01-02');
});

it('keeps the paper sack separate and avoids claiming a day for a week-only notice',()=>{
  expect(ribbleDay('2026-12-21',true,true).map(c=>c.colour)).toEqual(['burgundy','blue']);
  expect(ribbleDay('2026-12-31',true,true).map(c=>c.colour)).toEqual(['burgundy','blue','white']);
  expect(ribbleDay('2027-01-07',false,false).map(c=>c.colour)).toEqual(['burgundy','green']);
});
