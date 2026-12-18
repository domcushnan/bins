import {buildCalendar} from '../accounts/ics';
import {afterEach,expect,it,vi} from 'vitest';
import {roundOptions,alternatingRounds} from '../adapters/alternating-rounds';
import {coverageResult} from '../coverage-window';

const code='E06000046';
const dates=['2026-12-23','2026-12-30','2027-01-06','2027-01-13','2027-01-20','2027-01-27','2027-02-03','2027-02-10'];
afterEach(()=>vi.useRealTimers());

it.each(['PO36 9BX','PO30 2GN'])('keeps the checked Wednesday cycle separate from food estimates for %s',pc=>{
  const [home,...manual]=roundOptions(code,pc,new Date('2026-12-18T23:00Z'));
  expect(home.choice.uprn).toMatch(/^iow26-home-/);
  expect(home.address.endsWith(', '+pc)).toBe(true);
  expect(home.collections.map(c=>[c.date,c.bin_type,c.dateSource])).toEqual(dates.flatMap((date,i)=>[
    [date,i%2===(pc==='PO36 9BX'?0:1)?'general':'recycling','calendar'],
    [date,'food','estimate'],
  ]));
  expect(manual).toHaveLength(10);
  expect(manual.every(m=>m.collections.length===12 && m.collections.every(c=>c.dateSource==='estimate'))).toBe(true);
});
it('rejects a changed postcode or stale choice, preserving the manual picker',async()=>{
  vi.useFakeTimers().setSystemTime(new Date('2027-02-10T09:00Z'));
  const adapter=alternatingRounds(code);
  const [home]=await adapter.lookupAddresses('PO30 2GN');
  expect(await adapter.getCollections(home)).toHaveLength(2);
  expect(await adapter.getCollections({...home,postcode:'PO36 9BX'})).toEqual([]);
  vi.setSystemTime(new Date('2027-02-11T00:00Z'));
  expect(await adapter.getCollections(home)).toEqual([]);
  expect(await adapter.lookupAddresses(home.postcode)).toHaveLength(10);
  expect(['2027-02-03','2027-02-04','2027-02-10','2027-02-11','2027-03-26'].map(day=>coverageResult(code,'verified',day)))
    .toEqual(['verified','partial','partial','estimates','unresolved']);
});

it('distinguishes the caddy from the checked round in calendar exports',()=>{
  const [home,manual]=roundOptions(code,'PO30 2GN',new Date('2026-12-19T00:00Z'));
  const calendar=(r:typeof home)=>buildCalendar({code,council:'Isle of Wight',collections:r.collections,
    uidSeed:'test',siteUrl:'https://example.org'}).replace(/\r\n /g,'');
  expect(calendar(home)).toContain('Food waste (estimated)');
  expect(calendar(home)).toContain('MY BIN.DAY address check');
  expect(calendar(home)).not.toContain('Your address has not been checked');
  expect(calendar(home)).not.toContain(home.address);
  expect(calendar(manual)).toContain('Your address has not been checked');
});
