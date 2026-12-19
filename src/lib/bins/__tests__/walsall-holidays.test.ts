import {expect,it} from 'vitest';
import {walsallOptions} from '../adapters/walsall-holidays';
import {buildCalendar} from '../accounts/ics';

const on=(day:string)=>walsallOptions('WS4 1QZ',new Date(day+'T10:00Z'));
const rows=on('2026-12-19');
it('includes the early Saturday once per service, with the published return dates',()=>{
  const friday=rows.filter(r=>r.choice.display.startsWith('Friday'));
  expect(friday.map(r=>r.collections.map(c=>c.date))).toEqual([
    ['2026-12-19','2026-12-19','2027-01-08','2027-01-08'],
    ['2027-01-02','2027-01-02','2027-01-15','2027-01-15'],
  ]);
  expect(friday.map(r=>r.choice.uprn)).toEqual(['wal26-WS41QZ-2026-12-19','wal26-WS41QZ-2027-01-02']);
  for(const r of friday)expect(r.collections.map(c=>c.dateSource)).toEqual(['holiday','holiday','calendar','calendar']);
  expect(on('2026-12-20').find(r=>r.choice.uprn===friday[0].choice.uprn)?.collections.map(c=>c.bin_type)).toEqual(['general','recycling']);
  expect(on('2027-01-09')).toHaveLength(5);
  expect(on('2027-01-15')).toHaveLength(1);
  expect(on('2027-01-16')).toHaveLength(0);
});
it('uses two fortnightly estimates only for each non-Friday round, including Monday 28',()=>{
  const regular=rows.filter(r=>!r.choice.display.startsWith('Friday'));
  expect(regular.map(r=>r.collections.map(c=>c.date.slice(5)))).toEqual(
    [21,22,23,24,28,29,30,31].map(d=>{
      const jan='01-'+String(d-17).padStart(2,'0');
      return ['12-'+d,'12-'+d,jan,jan];
    }));
  for(const {collections} of regular){
    expect(collections.map(c=>c.colour)).toEqual(['grey','green','grey','green']);
    expect(collections.every(c=>c.dateSource==='estimate' && c.notes?.includes('estimated') && !c.notes.includes('extra'))).toBe(true);
  }
  expect(on('2027-01-05').flatMap(r=>r.collections).every(c=>c.date>='2027-01-05')).toBe(true);
});
it('labels fortnightly projections in exported calendars without marking published Fridays as estimates',()=>{
  for(const {choice,collections} of rows){
    const feed=buildCalendar({code:'E08000030',council:'Walsall',siteUrl:'https://example.org',uidSeed:'test',
      collections,now:new Date('2026-12-19T03:00Z')}).replace(/\r\n /g,'');
    const lines=feed.split('\r\n').filter(s=>s.startsWith('SUMMARY:'));
    expect(lines).toHaveLength(2);
    for(const line of lines)expect(line.includes('(estimated)')).toBe(!choice.display.startsWith('Friday'));
  }
});
