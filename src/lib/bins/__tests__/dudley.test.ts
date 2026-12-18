import {expect,it} from 'vitest';
import {dudleyDates} from '../adapters/dudley';

it('keeps the four next Dudley streams without projecting extra collections',()=>{
  const result = dudleyDates(`
    Food waste
    Monday 21 December
    Weekly collection
    Refuse
    Tuesday 29 December
    Fortnightly collection
    Recycling
    Monday 21 December
    Fortnightly collection
    Garden waste
    Tuesday 5 January
    Fortnightly collection
    Recycling Friday 21 December
  `,new Date('2026-12-18'));
  expect(result.map(c=>[c.date,c.bin_type])).toEqual([
    ['2026-12-21','food'],['2026-12-21','recycling'],['2026-12-29','general'],['2027-01-05','garden'],
  ]);
});
