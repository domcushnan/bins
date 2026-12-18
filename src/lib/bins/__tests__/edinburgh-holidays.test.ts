import {it,expect} from 'vitest';
import {edinburghSchedule,edinburghStreams} from '../adapters/edinburgh';
import {scheduleDates,obsoleteSchedule} from '../collection-time';
import {buildCalendar} from '../accounts/ics';

const code='S12000036';
const streams=edinburghStreams({'calendar code':'Fri_2'},'Friday');
const rows=edinburghSchedule(streams,new Date('2026-12-18'));
it('keeps the two kerbside windows and food Mondays separate across New Year',()=>{
  const {collections,collectionWindows}=scheduleDates(code,rows);
  expect(collectionWindows).toEqual([
    {first:'2026-12-27',second:'2026-12-28',services:['Green bin (mixed recycling)','Glass box']},
    {first:'2027-01-03',second:'2027-01-04',services:['Grey bin (non-recyclable waste)']},
  ]);
  expect(collections.filter(c=>c.dateSource==='holiday').map(c=>[c.date,c.bin_type]))
    .toEqual([['2026-12-28','food'],['2027-01-04','food']]);
  expect(obsoleteSchedule(code,rows)).toBe(false);
  expect(obsoleteSchedule(code,[{...rows[0],dateSource:undefined}])).toBe(true);
  const onMonday=scheduleDates(code,edinburghSchedule(streams,new Date('2026-12-28')));
  expect(onMonday.collectionWindows).toEqual(collectionWindows);
  expect(onMonday.collections[0].date).toBe('2026-12-28');
});
it('uses Saturday for mixed recycling boxes and keeps non-Friday food untouched',()=>{
  const box=edinburghSchedule(edinburghStreams({'box collection day':'Friday'},'Tuesday'),new Date('2026-12-18'));
  expect(box.filter(c=>c.dateSource==='holiday').map(c=>[c.date,c.bin_type]))
    .toEqual([['2026-12-26','glass'],['2027-01-02','recycling']]);
  expect(box.filter(c=>c.bin_type==='food').every(c=>c.dateSource==='estimate' && new Date(c.date).getUTCDay()===2)).toBe(true);
});
it('omits cancelled and ambiguous dates from feeds',()=>{
  const feed=buildCalendar({code,council:'Edinburgh',collections:rows,uidSeed:'test',siteUrl:'https://example.org'}).replace(/\r\n /g,'');
  expect(feed).toContain('DTSTART;VALUE=DATE:20261228');
  expect(feed).toContain('6am');
  expect(feed).not.toContain('7am');
  for(const date of ['20261225','20261227','20270101','20270103']) expect(feed).not.toContain('DTSTART;VALUE=DATE:'+date);
});
