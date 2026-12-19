import {afterEach,expect,it,vi} from 'vitest';
import {southHamsOptions,southHamsHolidays} from '../adapters/south-hams-holidays';
import {residentAdapter} from '../adapters/alternating-rounds';

afterEach(()=>vi.useRealTimers());
it('keeps the South Hams holiday rounds independent of the withdrawn property adapter',()=>{
  const pc='TQ7 1BB';
  vi.useFakeTimers().setSystemTime(new Date('2026-12-18T12:00Z'));
  expect(residentAdapter('E07000044',null,pc)).toBe(southHamsHolidays);
  expect(residentAdapter('E07000044',{active:true},pc)).toBeNull();
  const rows=southHamsOptions(pc);
  expect(rows).toHaveLength(10);
  for(const [i,r] of rows.entries()){
    const days=(kind:string)=>r.collections.filter(c=>c.bin_type===kind).map(c=>c.date.slice(-2)).join(' ');
    expect(days('general')).toBe(['30 12','06','31 13','07','02 14','08','04 15','09','29 11','05 16'][i]);
    expect(days('food')).toBe(days('recycling'));
    expect(days('garden')).toBe('');
  }
  vi.setSystemTime(new Date('2027-01-17T12:00Z'));
  expect(southHamsOptions(pc)).toEqual([]);
  expect(residentAdapter('E07000044',null,pc)).toBeNull();
});

it('keeps opposite Tuesday refuse rounds separate and labels reminders and projections',async()=>{
  vi.useFakeTimers().setSystemTime(new Date('2026-12-18T19:00Z'));
  for(const [pc,refuse,projected,other] of [
    ['PL21 0PN','2026-12-22',['2027-01-07'],'PL8 1HY'],
    ['PL8 1HY','2026-12-31',['2027-01-13'],'PL21 0PN'],
  ] as const){
    const [home,...options]=await southHamsHolidays.lookupAddresses(pc);
    expect(home.uprn).toMatch(/^sh26-home-/);
    expect(options).toEqual(southHamsOptions(pc).map(o=>o.choice));
    expect(await southHamsHolidays.lookupSelection!(other,home.uprn)).toBeNull();
    const rows=await southHamsHolidays.getCollections(home);
    expect(rows.filter(r=>r.dateSource==='council').map(r=>[r.bin_type,r.date]))
      .toEqual([['recycling','2026-12-22'],['general',refuse]]);
    expect(rows.filter(r=>r.bin_type==='food').map(r=>r.dateSource)).toEqual(Array(4).fill('estimate'));
    expect(rows.filter(r=>r.bin_type==='general' && r.dateSource==='estimate').map(r=>r.date)).toEqual(projected);
    expect(rows.filter(r=>r.dateSource==='holiday').map(r=>r.date)).toEqual(['2026-12-31','2027-01-07','2027-01-13']);
  }
  vi.setSystemTime(new Date('2027-01-14T10:00Z'));
  expect((await southHamsHolidays.lookupAddresses('PL8 1HY')).some(a=>a.uprn.startsWith('sh26-home-'))).toBe(false);
});

it.each([
  ['PL9 8FU','2026-12-21','2027-01-06','2027-01-12'],
  ['TQ6 9PL','2026-12-24','2027-01-09','2027-01-15'],
  ['TQ6 9GB','2026-12-24',null,'2027-01-15'],
  ['PL7 5JQ','2026-12-23','2027-01-08','2027-01-14'],
  ['TQ7 1TP','2026-12-22','2027-01-07','2027-01-13'],
  ['TQ10 9NR','2026-12-29',null,'2027-01-16'],
  ['TQ10 9FE','2026-12-29',null,'2027-01-16'],
] as const)('uses the checked service dates only once in %s',async(pc,day,projected,last)=>{
  vi.useFakeTimers().setSystemTime(new Date('2026-12-19T10:00Z'));
  const [home]=await southHamsHolidays.lookupAddresses(pc);
  expect(home.uprn).toMatch(/^sh26-home-/);
  const rows=await southHamsHolidays.getCollections(home);
  expect(rows.filter(c=>c.dateSource==='council').map(c=>[c.date,c.bin_type])).toEqual(
    projected?[[day,'recycling'],[day,'general']]:[[day,'recycling']]);
  expect(rows.filter(c=>c.bin_type==='general').map(c=>c.date)).toEqual(projected?[day,projected]:[]);
  expect(rows.filter(c=>c.bin_type==='food').map(c=>c.dateSource)).toEqual(Array(4).fill('estimate'));
  expect(rows.filter(c=>c.bin_type==='recycling' && c.dateSource==='holiday')).toHaveLength(3);
  expect(new Set(rows.map(c=>c.date+c.bin_type)).size).toBe(rows.length);
  expect(rows.at(-1)?.date).toBe(last);
  vi.setSystemTime(new Date(Date.parse(last)+86400000));
  expect(await southHamsHolidays.lookupSelection!(pc,home.uprn)).toBeNull();
});
