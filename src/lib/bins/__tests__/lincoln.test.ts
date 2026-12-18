import {expect, it} from 'vitest';
import {lincolnDates} from '../adapters/lincoln';
import {jointService} from '../shared-service';

it('keeps Lincoln’s consecutive collections and same-day waste types', () => {
  const dates = lincolnDates(`
    Orange (Food)
    Collection On: Friday 18 December 2026
    Brown (Recycling) Collection On: Friday 18 December 2026
    Black (Refuse) Collection On: Saturday 19 December 2026
    Orange (Food) Collection On: Saturday 19 December 2026
    Orange (Food) Collection On: Saturday 19 December 2026
    Black (Refuse) Collection On: Saturday 12 December 2026
    Calendar updated 20 December 2026
  `,new Date('2026-12-18'));
  expect(dates.map(d => [d.date,d.bin_type])).toEqual([
    ['2026-12-18','food'],['2026-12-18','recycling'],
    ['2026-12-19','general'],['2026-12-19','food'],
  ]);
  expect(jointService('E07000138',null)).toBe(true);
  expect(jointService('E07000138',{active:false})).toBe(false);
});
