import {expect,it} from 'vitest';
import {northSomersetRows,wiganCards} from '../adapters/postcode-calendar';
import {collectionLabel} from '../collection-label';
const now=new Date('2026-12-18T09:30:00Z');
it('retains today alongside the Wigan following visit, keeping recycling colours separate',()=>{
  const visits=wiganCards([
    {heading:'Black Bin',today:true,date:'8 Jan 2027'},
    {heading:'Green Bin',today:true,date:'15 Jan 2027'},
    {heading:'Brown Bin',today:false,date:'24 Dec 2026'},
    {heading:'Blue Bin',today:false,date:'31 Dec 2026'},
    {heading:'Black Bin',today:false,date:'27 Nov 2026'},
  ],now);
  expect(visits.map(c=>c.date)).toEqual(['2026-12-18','2026-12-18','2026-12-24','2026-12-31','2027-01-08','2027-01-15']);
  expect(collectionLabel('E08000010',visits[2])).toContain('Brown');
  expect(collectionLabel('E08000010',visits[3])).toContain('Blue');
});
it('retains North Somerset Sunday moves and rejects stale or contradictory weekdays',()=>{
  const visits=northSomersetRows([
    ['Rubbish','Friday 18 December','Friday 8 January'],
    ['Recycling','Friday 18 December','Sunday 27 December'],
    ['Food','Friday 11 December','Tuesday 27 December'],
    ['Garden waste','Monday 25 January',''],
  ],now);
  expect(visits.map(c=>c.date)).toEqual(['2026-12-18','2026-12-18','2026-12-27','2027-01-08','2027-01-25']);
  expect(collectionLabel('E06000024',visits[4])).toContain('subscribers');
});
