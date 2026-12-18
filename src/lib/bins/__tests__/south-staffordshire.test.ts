import {it,expect} from 'vitest';
import {southStaffordshireDates} from '../adapters/south-staffordshire';

it('combines the leading card and subsequent household schedule rows',()=>{
  const text=[
    'Your next collection is on','Friday, 18 December 2026','Collection type',
    'Recycling & Garden Waste & Food Waste','Collection Type\tDate',
    'General Waste & Food Waste\tThursday, 24 December 2026',
    'General Waste & Food Waste\tThursday, 24 December 2026',
  ].join('\n');
  const results=southStaffordshireDates(text,new Date('2026-12-18T09:00Z'));
  expect(results.map(r=>r.bin_type)).toEqual(['recycling','garden','food','general','food']);
  expect(results.map(r=>r.date)).toEqual(['2026-12-18','2026-12-18','2026-12-18','2026-12-24','2026-12-24']);
});
