import {expect,it} from 'vitest';
import {greenwichDates} from '../adapters/_london-holidays';
import {roundsToCollections} from '../adapters/lewisham';
import {hillingdonWeekly} from '../adapters/hillingdon';
import {obsoleteSchedule} from '../collection-time';
import {collectionLabel} from '../collection-label';
import {buildCalendar} from '../accounts/ics';

const now=new Date('2026-12-18T09:00Z');
it('uses the black bin calendar on the original date, and the holiday table on the actual date',()=>{
  const b=greenwichDates(2,'Week B','2026-12-18');
  expect(b.filter(c=>c.bin_type==='general').map(c=>c.date)).toEqual(['2026-12-22']);
  expect(b.filter(c=>c.bin_type==='food').map(c=>c.date)).toEqual(['2026-12-22','2026-12-31','2027-01-06']);
  expect(greenwichDates(2,'Week A','2026-12-18').filter(c=>c.bin_type==='general').map(c=>c.date)).toEqual(['2026-12-31']);
  expect(b.every(c=>['holiday','calendar'].includes(c.dateSource!))).toBe(true);
  expect(obsoleteSchedule('E09000011',[{...b[0],dateSource:undefined}])).toBe(true);
  const feed=buildCalendar({code:'E09000011',council:'Example',uidSeed:'x',siteUrl:'https://example.invalid',collections:b,now});
  expect(feed).toContain('DTSTART;VALUE=DATE:20261231');
  expect(feed).not.toContain('DTSTART;VALUE=DATE:20261229');
  expect(feed).not.toContain('May include estimates');
});
it('carries delayed visits into January and never invents a new fortnightly cycle',()=>{
  expect(greenwichDates(5,'Week A','2027-01-04').filter(c=>c.bin_type==='general').map(c=>c.date)).toEqual(['2027-01-04']);
  expect(greenwichDates(5,'Weekly','2027-01-04').filter(c=>c.bin_type==='general').map(c=>c.date)).toEqual(['2027-01-04','2027-01-09']);
  expect(greenwichDates(5,'Week B','2027-01-14').map(c=>c.dateSource)).toEqual(['estimate','estimate']);
  expect(greenwichDates(1,'Unknown','2026-12-22')).toEqual([]);
});
it('moves a Hillingdon date once and keeps the London day in summer',()=>{
  expect(hillingdonWeekly(4,now).slice(0,3).map(c=>c.date)).toEqual(['2026-12-24','2027-01-02','2027-01-08']);
  expect(hillingdonWeekly(5,new Date('2026-12-28'))[0].date).toBe('2026-12-28');
  expect(hillingdonWeekly(5,new Date('2027-01-04'))[0].date).toBe('2027-01-04');
  expect(hillingdonWeekly(1,new Date('2027-06-06T23:45Z'))[0].date).toBe('2027-06-07');
});
it('respects already moved anchors, delayed days, and collections brought forward',()=>{
  const rounds=[{name:'Refuse',weekday:5,frequency:'fortnightly' as const}];
  const rows=roundsToCollections({rounds,nextDate:'2027-01-02'},new Date('2027-01-02'),16);
  expect(rows.map(c=>[c.date,c.dateSource])).toEqual([['2027-01-02','council'],['2027-01-15','estimate']]);
  expect(collectionLabel('E09000023',rows[1])).toContain('estimated');
  const weekly=[{name:'Recycling',weekday:3,frequency:'weekly' as const}];
  expect(roundsToCollections({rounds:weekly,nextDate:null},new Date('2026-12-23'),8).map(c=>c.date)).toEqual(['2026-12-30']);
});
