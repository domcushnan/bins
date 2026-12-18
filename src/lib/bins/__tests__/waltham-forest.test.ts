import {expect, it} from 'vitest';
import {walthamDates} from '../adapters/waltham-forest';

it('retains separate dated communal streams, refusing loading text or inconsistent weekdays', () => {
  const now = new Date('2026-12-18');
  const rows = walthamDates(`
    Next Collections
    Communal Recycling Collection Service
    First collection: Thursday 24 December
    Communal Refuse Collection Service
    First collection: Thursday 24 December
    Food Waste Collection Service
    First collection: Thursday 24 December
    Garden Waste Collection Service
    First collection: Friday 24 December
  `,now);
  expect(rows.map(x=>x.bin_type)).toEqual(['recycling','general','food']);
  expect(rows.every(x=>x.date==='2026-12-24')).toBe(true);
  expect(walthamDates('Please wait while we load your collection information..',now)).toEqual([]);
  expect(walthamDates('Recycling Collection Service First collection: Thursday 7 January',now)[0].date).toBe('2027-01-07');
});
