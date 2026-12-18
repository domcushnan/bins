import {it,expect} from 'vitest';
import {fulhamCollections,HAMMERSMITH_FULHAM_GSS_CODE as code} from '../adapters/hammersmith-fulham';
import {obsoleteSchedule} from '../collection-time';
import {collectionLabel} from '../collection-label';
import {buildCalendar} from '../accounts/ics';

const now=new Date('2026-12-18T10:00Z');
const result=(...rows:string[])=>'<div class="nearest-search-results"><ol>'+
  rows.map(r=>'<li><a>'+r+'</a></li>').join('')+'</ol></div>';
const html=result('Tuesday and Friday - Recycling','Tuesday, Friday – Waste');
it('retains multiple services and replaces the festive Friday collections in the app and calendar',()=>{
  const rows=fulhamCollections(html,now);
  expect(rows).toHaveLength(24);
  expect(rows.filter(c=>c.dateSource==='holiday').map(c=>[c.date,c.bin_type])).toEqual([
    ['2026-12-27','general'],['2026-12-27','recycling'],
    ['2026-12-29','general'],['2026-12-29','recycling'],
    ['2027-01-02','general'],['2027-01-02','recycling'],
  ]);
  expect(collectionLabel(code,rows[0])).toBe('General waste (estimated)');
  expect(obsoleteSchedule(code,rows)).toBe(false);
  expect(obsoleteSchedule(code,[{...rows[0],dateSource:undefined}])).toBe(true);
  const ics=buildCalendar({collections:rows,now,code,council:'H&F',siteUrl:'https://example.org',uidSeed:'sample'}).replace(/\r\n /g,'');
  expect(ics).toContain('DTSTART;VALUE=DATE:20261227');
  expect(ics).toContain('DTSTART;VALUE=DATE:20270102');
  expect(ics).not.toContain('DTSTART;VALUE=DATE:20261225');
  expect(ics).not.toContain('DTSTART;VALUE=DATE:20270101');
  expect(ics).toContain('before 6am');
  expect(ics).not.toContain('7am');
});
it('preserves delayed visits when the original day is past and combines coincident dates',()=>{
  const events=fulhamCollections(result('Friday &amp; Saturday - Recycling'),new Date('2026-12-27T01:00Z'));
  expect(events.filter(c=>c.date==='2026-12-27')).toHaveLength(1);
  expect(events.filter(c=>c.date==='2027-01-02')).toHaveLength(1);
});
it('applies winter garden suspension without inferring any household subscription',()=>{
  const visits=fulhamCollections(result('Monday - Garden waste'),now);
  expect(visits.slice(0,2).map(x=>x.date)).toEqual(['2026-12-21','2027-01-18']);
  expect(fulhamCollections(html,now).some(c=>c.bin_type==='garden')).toBe(false);
});
it('rejects unrelated lists and unknown weekday formats and uses London dates',()=>{
  const page=result('Friday or Monday - Waste','Sunday - Waste')+'<ol><li>Tuesday - Recycling</li></ol>';
  const rows=fulhamCollections(page,new Date('2027-06-06T23:20Z'));
  expect(rows).toHaveLength(6);
  expect(rows[0].date).toBe('2027-06-13');
});
