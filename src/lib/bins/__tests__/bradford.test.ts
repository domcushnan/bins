import {expect,it} from 'vitest';
import {bradfordDates} from '../adapters/bradford';

it('uses the printed Bradford calendar without assuming an undated service',()=>{
  const dates=bradfordDates(`
    Food Waste
    Food waste instructions
    General waste
    Wed Dec 16 2026
    Wed Dec 30 2026
    Recycling waste
    Wed Dec 23 2026
    Wed Feb 03 2027
    Wed Feb 03 2027
    Garden waste
    Wed Feb 03 2027
    Fri Feb 03 2027
  `,new Date('2026-12-18'));
  expect(dates.map(c=>[c.date,c.bin_type])).toEqual([
    ['2026-12-23','recycling'],['2026-12-30','general'],
    ['2027-02-03','recycling'],['2027-02-03','garden'],
  ]);
});
