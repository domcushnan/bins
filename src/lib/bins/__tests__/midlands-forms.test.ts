import {southDerbyshireDates} from '../adapters/south-derbyshire';
import {it,expect} from 'vitest';
import {northKestevenDates} from '../adapters/north-kesteven';

const now = new Date('2026-12-18T12:00Z');

it('retains simultaneous North Kesteven services and drops past dates',()=>{
  const dates = northKestevenDates([
    'Black (Residual waste) bin on Monday, 21 December 2026',
    'Green lidded (Recycling) bin on Monday, 21 December 2026',
    'Black (Residual waste) bin on Monday, 14 December 2026',
    'Black (Residual waste) bin on Monday, 21 December 2026',
  ],now);
  expect(dates.map(c=>[c.date,c.bin_type])).toEqual([['2026-12-21','general'],['2026-12-21','recycling']]);
});

it('keeps both South Derbyshire festive rounds and the distinct bins on each day',()=>{
  const dates = southDerbyshireDates([
    '18 December 2026\nBlack and Food Waste Bins',
    '19 December 2026\nGreen, Brown and Food Waste Bins',
    '19 December 2026\nGreen, Brown and Food Waste Bins',
    '02 January 2027\nBlack and Food Waste Bins',
    '31 February 2027\nBlack and Food Waste Bins',
  ],now);
  expect(dates.map(c=>c.bin_type)).toEqual(['general','food','recycling','garden','food','general','food']);
  expect(dates[2].date).toBe('2026-12-19');
  expect(dates[6].date).toBe('2027-01-02');
});
