import {expect,it} from 'vitest';
import {buildCalendar} from '../accounts/ics';
import {coverageResult} from '../coverage-window';
import {enfieldOptions,enfieldHomes} from '../adapters/enfield-holidays';
it('applies the published changes only to the selected order of bins',()=>{
  const on=(date:string)=>enfieldOptions('EN1 3UL',new Date(date+'T12:00Z'));
  const all=on('2026-12-24');
  expect(all).toHaveLength(15);
  const days=['29 05','30 06','31 07','24 02 08','28 04 09'];
  all.slice(0,10).forEach(({collections},i)=>{
    expect(collections.filter(c=>c.bin_type==='food').map(c=>c.date.slice(-2)).join(' ')).toBe(days[Math.floor(i/2)]);
    expect(collections[0].bin_type).toBe(i%2?'recycling':'general');
    expect(collections[2].bin_type).toBe(i%2?'general':'recycling');
  });
  for(const [i,row] of all.slice(10).entries()){
    expect(row.collections.every(c=>c.bin_type==='food')).toBe(true);
    expect(row.collections.map(c=>c.date.slice(-2)).join(' ')).toBe(days[i]);
  }
  expect(on('2027-01-09')).toHaveLength(3);
  expect(on('2027-01-10')).toEqual([]);
});

it('applies the council shift once and never substitutes a disputed recycling date',()=>{
  const choices=(pc:string,date='2026-12-19')=>enfieldHomes(pc,new Date(date+'T10:00Z'));
  const a=choices('EN1 3RA'),b=choices('N14 6QH');
  expect(a).toHaveLength(16);
  expect(b).toHaveLength(16);
  expect(a[0].choice.uprn).not.toBe(b[0].choice.uprn);
  expect(a[0].collections.map(c=>[c.bin_type,c.date,c.dateSource])).toEqual([
    ['food','2026-12-23','calendar'],['recycling','2026-12-23','calendar'],['general','2026-12-31','holiday'],
  ]);
  expect(a[0].collections[2].usualDate).toBe('2026-12-30');
  expect(b[0].collections.map(c=>[c.date,c.bin_type])).toEqual([['2026-12-21','food'],['2026-12-21','general']]);
  expect(choices('N14 6QH','2026-12-22').some(o=>o.choice.uprn.includes('-home-'))).toBe(false);
  expect(choices('EN1 3RA','2026-12-31')[0].collections).toHaveLength(1);
  expect(choices('EN1 3RA','2027-01-01').some(o=>o.choice.uprn.includes('-home-'))).toBe(false);
  expect(coverageResult('E09000010','partial','2027-01-01')).toBe('calendar');
});

it('includes upcoming regular days before the council holiday timetable without changing the selected order',()=>{
  const now=new Date('2026-12-19T10:00Z');
  const all=enfieldOptions('EN1 3UL',now);
  for(const [i,row] of all.entries()){
    const day=i<10?Math.floor(i/2):i-10;
    const prior=row.collections.filter(c=>c.dateSource==='estimate');
    expect(prior).toHaveLength(day>=3?0:i>=10?1:2);
    if(day>=3)continue;
    const date='2026-12-'+(21+day);
    expect(prior.every(c=>c.date===date)).toBe(true);
    expect(prior.map(c=>c.bin_type)).toEqual(i>=10?['food']:[i%2?'general':'recycling','food']);
    const lines=buildCalendar({code:'E09000010',collections:row.collections,now,council:'Enfield',
      siteUrl:'https://example.org',uidSeed:'test'}).replace(/\r\n /g,'').split('\r\n').filter(s=>s.startsWith('SUMMARY:'));
    expect(lines.filter(line=>line.includes('(estimated)'))).toHaveLength(1);
    const tomorrow=new Date(date+'T10:00Z');
    tomorrow.setUTCDate(tomorrow.getUTCDate()+1);
    const next=enfieldOptions('EN1 3UL',tomorrow)[i];
    expect(next.choice.uprn).toBe(row.choice.uprn);
    expect(next.collections).toEqual(row.collections.slice(prior.length));
  }
});

it('keeps a conflicting rubbish day out and shifts a matching Tuesday recycling visit exactly once',()=>{
  const checked=(pc:string,date:string)=>enfieldHomes(pc,new Date(date+'T10:00Z'))
    .find(o=>o.choice.uprn.startsWith('en26-home-'))?.collections;
  expect(checked('EN1 1HT','2026-12-19')).toMatchObject([
    {date:'2026-12-21',bin_type:'food'},{date:'2026-12-21',bin_type:'recycling'},
  ]);
  expect(checked('EN1 1HT','2026-12-22')).toBeUndefined();
  expect(checked('N13 4BN','2026-12-19')).toMatchObject([
    {date:'2026-12-22',bin_type:'food'},{date:'2026-12-22',bin_type:'general'},
    {date:'2026-12-30',bin_type:'recycling',usualDate:'2026-12-29',dateSource:'holiday'},
  ]);
  expect(checked('N13 4BN','2026-12-30')).toMatchObject([{date:'2026-12-30',usualDate:'2026-12-29'}]);
  expect(checked('N13 4BN','2026-12-31')).toBeUndefined();
});

it('retains Enfield household attribution when only the shifted collection is left',()=>{
  const now=new Date('2026-12-30T10:00Z');
  const {collections}=enfieldHomes('N13 4BN',now)[0];
  const feed=buildCalendar({code:'E09000010',council:'Enfield',collections,now,
    siteUrl:'https://example.org',uidSeed:'test'}).replace(/\r\n /g,'');
  expect(feed).toContain('MY BIN.DAY');
  expect(feed).toContain('20261230');
  expect(feed).not.toContain('Your address has not been checked');
});

it('does not share selection IDs for two homes with the same observed dates',()=>{
  const now=new Date('2026-12-19T10:00Z');
  const a=enfieldHomes('N13 4BN',now)[0],b=enfieldHomes('N14 7EP',now)[0];
  expect(a.choice.uprn).not.toBe(b.choice.uprn);
  expect(a.collections).toEqual(b.collections);
  expect(b.collections[2].usualDate).toBe('2026-12-29');
});

it('keeps weekly Enfield food reminders apart from listed services and exports',async()=>{
  const {enfieldFoodReminder}=await import('../enfield-food');
  const now=new Date('2026-12-19T12:00Z');
  for(const [pc,usual,date] of [
    ['EN1 1HT','2026-12-28','2026-12-29'],
    ['N14 7EP','2026-12-29','2026-12-30'],
    ['EN1 3RA','2026-12-30','2026-12-31'],
  ]){
    const rows=enfieldHomes(pc,now)[0].collections;
    const original=structuredClone(rows);
    expect(enfieldFoodReminder(rows,'2026-12-19')).toEqual({usual,date});
    expect(enfieldFoodReminder(rows,'2027-01-01')).toBeNull();
    expect(enfieldFoodReminder(rows.filter(r=>r.bin_type==='food'),'2026-12-19')).toBeNull();
    expect(enfieldFoodReminder([...rows,{...rows[0],date,bin_type:'food'}],'2026-12-19')).toBeNull();
    expect(rows).toEqual(original);
  }
  const later=enfieldHomes('N14 7EP',new Date('2026-12-29T09:00Z'))[0].collections;
  expect(enfieldFoodReminder(later,'2026-12-29')).toEqual({usual:'2026-12-29',date:'2026-12-30'});
  expect(enfieldFoodReminder(later,'2026-12-31')).toBeNull();
  expect(enfieldFoodReminder(enfieldOptions('N14 7EP',now)[0].collections,'2026-12-19')).toBeNull();
});

it('counts only unexpired Enfield household choices and never counts manual rounds',async()=>{
  const {enfieldHomeCount}=await import('../adapters/enfield-holidays');
  const {default:homes}=await import('../enfield-checked.json');
  const at=(day:string)=>enfieldHomeCount(new Date(day+'T08:00Z'));
  expect(at('2026-12-18')).toBe(0);
  expect(at('2026-12-19')).toBe(Object.keys(homes).length);
  expect(at('2026-12-22')).toBeLessThan(at('2026-12-21'));
  expect(at('2027-01-03')).toBe(0);
  expect(at('2027-01-10')).toBe(0);
  const candidate=enfieldHomes('EN1 1HS',new Date('2026-12-19T12:00Z'))[0];
  expect(candidate.collections.map(c=>[c.date,c.bin_type])).toEqual([
    ['2026-12-21','food'],['2026-12-21','recycling'],
  ]);
  const calendar=buildCalendar({code:'E09000010',council:'Enfield',collections:candidate.collections,
    now:new Date('2026-12-19T12:00Z'),siteUrl:'https://example.org',uidSeed:'test'});
  expect(calendar).not.toContain('20261229');
  expect(calendar).not.toContain('20261231');
});

it.each(['N13 4LR','N14 7EX'])('keeps only the supported services at %s',postcode=>{
  const row=enfieldHomes(postcode,new Date('2026-12-19T10:00Z'))[0];
  expect(row.collections).toMatchObject([
    {date:'2026-12-22',bin_type:'food',dateSource:'calendar'},
    {date:'2026-12-22',bin_type:'general',dateSource:'calendar'},
    {date:'2026-12-30',usualDate:'2026-12-29',bin_type:'recycling',dateSource:'holiday'},
  ]);
});

it('keeps the Enfield Wednesday visit and moves only the following recycling date',()=>{
  const on=(day:string)=>enfieldHomes('EN2 0AE',new Date(day+'T12:00Z'))
    .filter(o=>o.choice.uprn.startsWith('en26-home-'));
  const homes=on('2026-12-19');
  expect(homes).toHaveLength(1);
  const visits=homes[0].collections;
  expect(visits).toMatchObject([
    {bin_type:'food',date:'2026-12-23',dateSource:'calendar'},
    {bin_type:'general',date:'2026-12-23',dateSource:'calendar'},
    {bin_type:'recycling',date:'2026-12-31',usualDate:'2026-12-30',dateSource:'holiday'},
  ]);
  expect(on('2026-12-31')[0].collections).toEqual(visits.slice(-1));
  expect(on('2027-01-01')).toHaveLength(0);
  const feed=buildCalendar({code:'E09000010',council:'Enfield',collections:visits,
    now:new Date('2026-12-19T12:00Z'),siteUrl:'https://example.org',uidSeed:'test'});
  expect(feed).not.toContain('DTSTART;VALUE=DATE:20261230');
  expect(feed.match(/DTSTART;VALUE=DATE:20261231/g)).toHaveLength(1);
});

it.each(['EN3 6XZ','EN3 6FZ'])('keeps the Thursday pair for %s and carries its following rubbish visit into January',postcode=>{
  const at=(day:string)=>enfieldHomes(postcode,new Date(day+'T12:00Z'))
    .find(o=>o.choice.uprn.startsWith('en26-home-'))?.collections;
  const rows=at('2026-12-24');
  expect(rows).toMatchObject([
    {date:'2026-12-24',bin_type:'food',dateSource:'calendar'},
    {date:'2026-12-24',bin_type:'recycling',dateSource:'calendar'},
    {date:'2027-01-02',usualDate:'2026-12-31',bin_type:'general',dateSource:'holiday'},
  ]);
  expect(at('2027-01-02')).toEqual(rows?.slice(-1));
  expect(at('2027-01-03')).toBeUndefined();
});

it('omits a conflicting Thursday rubbish date from a Monday Enfield sample',()=>{
  const at=(day:string)=>enfieldHomes('N21 1AT',new Date(day+'T12:00Z'))
    .find(o=>o.choice.uprn.startsWith('en26-home-'))?.collections;
  expect(at('2026-12-21')).toMatchObject([
    {date:'2026-12-21',bin_type:'food',dateSource:'calendar'},
    {date:'2026-12-21',bin_type:'recycling',dateSource:'calendar'},
  ]);
  expect(at('2026-12-22')).toBeUndefined();
});

it.each(['EN3 5AB','EN3 7UG'])('keeps the opposite Thursday rotation for %s separate on the same holiday',postcode=>{
  const at=(date:string)=>enfieldHomes(postcode,new Date(date+'T12:00Z'))
    .find(o=>o.choice.uprn.startsWith('en26-home-'))?.collections;
  expect(at('2026-12-24')).toMatchObject([
    {date:'2026-12-24',bin_type:'food',dateSource:'calendar'},
    {date:'2026-12-24',bin_type:'general',dateSource:'calendar'},
    {date:'2027-01-02',usualDate:'2026-12-31',bin_type:'recycling',dateSource:'holiday'},
  ]);
  expect(at('2027-01-03')).toBeUndefined();
});
