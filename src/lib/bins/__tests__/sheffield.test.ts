import { expect, it } from 'vitest';
import { sheffieldDates } from '../adapters/sheffield';

it('reads dated calendar cells across New Year and keeps both recycling colours',()=>{
  const rows=sheffieldDates([
    {heading:'December 2026',cells:['14\nBlack Bin','21\nBlue Bin','28\nBlack Bin','28\nBlack Bin']},
    {heading:'January 2027',cells:['4\nBrown Bin','11','32\nBlack Bin','Reminder - Blue Bin']},
    {heading:'February',cells:['1\nBlack Bin']},
  ],new Date('2026-12-18'));
  expect(rows.map(e=>[e.date,e.bin_type,e.colour,e.dateSource])).toEqual([
    ['2026-12-21','recycling','blue','calendar'],
    ['2026-12-28','general','black','calendar'],
    ['2027-01-04','recycling','brown','calendar'],
  ]);
});
