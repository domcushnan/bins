import {expect,it} from 'vitest';
import {islingtonDates,ISLINGTON_GSS_CODE as code} from '../adapters/islington';
import {obsoleteSchedule} from '../collection-time';
import {buildCalendar} from '../accounts/ics';
import {collectionLabel} from '../collection-label';

const weekly=(name:string,days:string)=>`<li>${name} - container, collected every week on ${days}</li>`;
const waste='<h2>Waste and recycling collections</h2>';
const html=waste+'<ul>'+weekly('Mixed dry recycling','Wednesday, Saturday')+
  weekly('Non-recyclable rubbish','Monday, Thursday')+'</ul><h2>Mixed recycling points</h2>'+weekly('Glass','Friday');
const now=new Date('2026-12-18T09:00Z');
it('preserves every weekly visit and keeps non-recyclable rubbish separate',()=>{
  const dates=islingtonDates(html,now);
  expect(dates.slice(0,5).map(c=>[c.date,c.bin_type,c.dateSource])).toEqual([
    ['2026-12-19','recycling','estimate'],['2026-12-21','general','estimate'],
    ['2026-12-23','recycling','estimate'],['2026-12-24','general','holiday'],
    ['2026-12-29','general','holiday'],
  ]);
  expect(dates.some(c=>c.bin_type==='glass')).toBe(false);
  expect(obsoleteSchedule(code,dates)).toBe(false);
  expect(obsoleteSchedule(code,[{...dates[0],dateSource:undefined}])).toBe(true);
  expect(collectionLabel(code,dates[1])).toBe('General waste (estimated)');
  const ics=buildCalendar({council:'Islington',code,collections:dates,uidSeed:'sample',siteUrl:'https://example.org',now});
  expect(ics).toContain('General waste · Holiday timetable');
  expect(ics).not.toContain('DTSTART;VALUE=DATE:20261226');
});
it('applies changes once, including moved dates whose normal service is cancelled',()=>{
  const visits=islingtonDates(html,new Date('2027-01-02T08:00Z'));
  expect(visits.filter(c=>c.date==='2027-01-02').map(c=>c.bin_type)).toEqual(['general']);
  expect(visits.find(c=>c.date==='2027-01-10')?.bin_type).toBe('recycling');
  expect(visits.some(c=>c.date==='2027-01-16')).toBe(false);
  expect(visits.find(c=>c.date==='2027-01-18')?.dateSource).toBe('estimate');
  const food=islingtonDates(waste+weekly('Food waste','Friday and Sunday'),new Date('2027-01-04T09:00Z'));
  expect(food[0].date).toBe('2027-01-04');
  expect(food[2].date).toBe('2027-01-11');
});
it('omits ambiguous fortnightly services and invalid weekdays, using London midnight',()=>{
  const rows=waste+weekly('Garden waste','Friday').replace('every week','fortnightly')+
    weekly('Food waste','Monday or Tuesday')+weekly('Rubbish','Sunday');
  const dates=islingtonDates(rows,new Date('2027-06-06T23:10Z'));
  expect(dates[0].date).toBe('2027-06-13');
  expect(dates.every(c=>c.bin_type==='general')).toBe(true);
});
it('rejects a missing or different selected property',()=>{
  const page='<select id="Uprn"><option value="123" selected>Example</option></select>'+html;
  expect(islingtonDates(page,now,'123').length).toBeGreaterThan(0);
  expect(islingtonDates(page,now,'124')).toEqual([]);
  expect(islingtonDates(html,now,'123')).toEqual([]);
});
