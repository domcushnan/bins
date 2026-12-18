import {expect, it} from 'vitest';
import {northDevonDates, watfordDates} from '../adapters/property-calendar';

const now = new Date('2026-12-18T12:00Z');

it('uses each North Devon month column, ignoring old, repeated and impossible dates', () => {
  const rows = northDevonDates([
    ['Service','December 2026','January 2027','February 2027'],
    ['Black Bin','Tue 01\nTue 15\nTue 29','Tue 12\nTue 26','Tue 09\nTue 23'],
    ['Recycling','Thu 17\nThu 24','Thu 07\nThu 07','Thu 31'],
  ],now);
  expect(rows.map(c=>c.date)).toEqual(['2026-12-24','2026-12-29','2027-01-07','2027-01-12','2027-01-26','2027-02-09','2027-02-23']);
  expect(rows[0].bin_type).toBe('recycling');
  expect(rows[1].bin_type).toBe('general');
  expect(northDevonDates([['Choose address'],['Black Bin','Tue 22']],now)).toEqual([]);
});

it('uses the dated Watford bin labels and ignores disruption text and missed collection prompts', () => {
  const result = watfordDates(`
    Your collection schedule will change from 18 December.
    Usual collections will return to a normal schedule from 10 January.
    Black bin (non-recyclable waste)
    Your next collection is 22/12/2026
    Blue-lidded bin (recycling)
    Your next collection is 30/12/2026
    Brown bin (food waste)
    Your next collection is 22/12/2026
    Would you like to report a missed collection?
  `,now);
  expect(result.map(c=>[c.date,c.bin_type])).toEqual([
    ['2026-12-22','general'],['2026-12-22','food'],['2026-12-30','recycling'],
  ]);
});
