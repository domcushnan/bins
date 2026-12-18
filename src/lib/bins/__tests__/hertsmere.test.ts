import {expect,it} from 'vitest';
import {hertsmereDates} from '../adapters/hertsmere';
import {jointService} from '../shared-service';
import {buildCalendar} from '../accounts/ics';

const now=new Date('2026-12-18T10:00:00Z');
const rounds=(day:string,letter:string)=>['Refuse','Recycling','Green','Food'].map(s=>[s,day,s==='Food'?s:s+' '+letter]);

it('keeps alternative holiday dates out of the exact dates and calendar feed',()=>{
  const result=hertsmereDates(rounds('Tuesday','A'),now);
  expect(result.collectionWindows).toEqual([
    {first:'2026-12-21',second:'2026-12-22',services:['General waste','Food waste']},
    {first:'2026-12-29',second:'2026-12-30',services:['Recycling','Food waste']},
  ]);
  expect(result.collections.slice(0,2).map(c=>[c.date,c.bin_type])).toEqual([
    ['2027-01-05','general'],['2027-01-05','food'],
  ]);
  const feed=buildCalendar({...result,council:'Example',code:'E07000098',uidSeed:'example',siteUrl:'https://example.invalid',now});
  expect(feed).not.toContain('DTSTART;VALUE=DATE:202612');
  expect(feed).toContain('DTSTART;VALUE=DATE:20270105');
});

it('uses the reversed B calendar, exact Christmas changes and no festive garden dates',()=>{
  const {collections}=hertsmereDates(rounds('Monday','B'),now);
  expect(collections.slice(0,4).map(c=>[c.date,c.bin_type])).toEqual([
    ['2026-12-21','recycling'],['2026-12-21','food'],['2026-12-29','general'],['2026-12-29','food'],
  ]);
  expect(collections.find(c=>c.bin_type==='garden')?.date).toBe('2027-01-04');
  expect(collections.some(c=>c.date==='2027-05-04')).toBe(true);
  expect(collections.every(c=>c.date<='2027-06-30')).toBe(true);
});

it('restricts narrow garden rounds to Tuesday and fails closed on conflicting letters',()=>{
  const narrow=hertsmereDates(rounds('Thursday','Narrow'),now);
  expect(narrow.collections.find(c=>c.bin_type==='garden')?.date).toBe('2027-01-12');
  expect(narrow.collectionWindows[1].second).toBe('2027-01-02');
  expect(()=>hertsmereDates([...rounds('Tuesday','A'),['Green','Tuesday','Green B']],now)).toThrow();
  expect(hertsmereDates(rounds('Monday','B'),new Date('2027-07-01')).collections).toEqual([]);
});

it('recognises only the original unconfigured Hertsmere plan',()=>{
  const code='E07000098';
  const plan={gss_code:code,active:false,adapter_type:'planned',scrape_status:'planned',last_success:null,last_scraped:null,
    base_url:'https://hertsmere-services.onmats.com',notes:'Lookup gives weekday and calendar letter only; dates are in PDFs. No adapter.'};
  expect(jointService(code,plan)).toBe(true);
  expect(jointService(code,{...plan,notes:'Disabled'})).toBe(false);
  expect(jointService(code,{...plan,active:true})).toBe(false);
});
