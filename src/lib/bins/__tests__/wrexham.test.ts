import {expect, it} from 'vitest';
import {wrexhamDates} from '../adapters/wrexham';
import {collectionLabel} from '../collection-label';

it('reads only the services assigned to each Wrexham date over Christmas', () => {
  const rows = wrexhamDates(`
    Date Collection
    11/12/2026 General waste
    18/12/2026 Recycling / food
    Garden waste
    28/12/2026 General waste only
    08/01/2027 Recycling / food
    General waste
    15/01/2027 Recycling / food
    Garden waste
  `,new Date('2026-12-18'));
  expect(rows).toHaveLength(10);
  expect(rows.filter(r=>r.date==='2026-12-28').map(r=>r.bin_type)).toEqual(['general']);
  expect(rows.filter(r=>r.date==='2027-01-08').map(r=>r.bin_type).sort()).toEqual(['food','general','recycling']);
  expect(collectionLabel('W06000006',rows.find(r=>r.bin_type==='garden')!)).toContain('subscribers');
  expect(wrexhamDates('No dates available')).toEqual([]);
});
