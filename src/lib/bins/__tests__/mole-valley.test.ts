import {it,expect} from 'vitest';
import {moleValleyDates} from '../adapters/mole-valley';

it('retains only the dated services for the selected property',()=>{
  const dates=moleValleyDates(`
    Refuse (black bin)
    Next collection - (Thu) 24/12/2026
    Recycling (green bin)
    Next collection - (Thu) 17/12/2026
    Garden Waste (brown lid)
    No scheduled date
    Food Waste
    Next collection - (Fri) 18/12/2026
    Unrelated dates
    Next collection - (Fri) 25/12/2026
  `,new Date('2026-12-18T09:00Z'));
  expect(dates.map(c=>[c.date,c.bin_type])).toEqual([['2026-12-18','food'],['2026-12-24','general']]);
});
