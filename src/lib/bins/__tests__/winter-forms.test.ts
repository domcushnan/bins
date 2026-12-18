import {it,expect} from 'vitest';
import {folkestoneDates} from '../adapters/folkestone-hythe';
import {uttlesfordDates} from '../adapters/uttlesford';

const now=new Date('2026-12-18T00:00:00Z');

it('keeps both Folkestone recycling streams and the already revised holiday date',()=>{
  const text=[
    'Recycling (mixed)','(Thursday every other week)','Next Scheduled Collection:Thursday, 24 December 2026 (in 6 days)',
    'Paper & Card','Next Scheduled Collection:Thursday, 24 December 2026',
    'Food Waste','Last Scheduled Collection:Thursday, 24 December 2026',
    'General Waste','Next Scheduled Collection:Friday, 1 January 2027 (in 14 days)',
    'Garden Waste','Next Scheduled Collection:Friday, 1 January 2027',
  ].join('\n');
  expect(folkestoneDates(text,now).map(c=>[c.notes,c.date])).toEqual([
    ['Recycling (mixed)','2026-12-24'],['Paper & Card','2026-12-24'],['General Waste','2027-01-01'],
  ]);
});

it('uses the Uttlesford key and checks the year boundary, weekday and horizon',()=>{
  const rows=[
    {text:'Friday 18th December',icons:['key-green.png','key-brown.png']},
    {text:'Thursday 24th December',icons:['key-black.png','key-brown.png']},
    {text:'Saturday 2nd January',icons:['key-green.png','key-brown.png']},
    {text:'Thursday 2nd January',icons:['key-black.png']},
    {text:'Monday 1st March',icons:['key-black.png']},
  ];
  const dates=uttlesfordDates(rows,now);
  expect(dates.map(c=>c.bin_type)).toEqual(['recycling','food','general','food','recycling','food']);
  expect(dates[4].date).toBe('2027-01-02');
});
