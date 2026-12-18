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
