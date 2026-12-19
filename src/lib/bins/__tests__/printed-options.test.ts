import {afterEach,expect,it,vi} from 'vitest';
import {walsallHolidays} from '../adapters/walsall-holidays';
import {deanHolidays} from '../adapters/dean-holidays';
import {enfieldHolidays} from '../adapters/enfield-holidays';
import {westOxfordshireRounds} from '../adapters/west-oxfordshire-rounds';
import {nextStep} from '../steps';

afterEach(()=>vi.useRealTimers());
it.each([
  ['WS4 1QZ',walsallHolidays],['EN1 3UL',enfieldHolidays],
  ['OX18 1BG',westOxfordshireRounds],['GL17 0DY',deanHolidays],
] as const)('requires a current selection for %s',async(pc,adapter)=>{
  vi.useFakeTimers().setSystemTime(new Date('2026-12-19T12:00Z'));
  const [choice]=await adapter.lookupAddresses(pc);
  const result=await adapter.lookupSelection!(pc,choice.uprn);
  expect(result?.collections.length).toBeGreaterThan(0);
  expect(await adapter.getCollections(choice)).toEqual(result?.collections);
  expect(await adapter.lookupSelection!('SY22 6FG',choice.uprn)).toBeNull();
  vi.setSystemTime(new Date('2027-04-01T12:00Z'));
  expect(await adapter.lookupSelection!(pc,choice.uprn)).toBeNull();
  expect(await adapter.getCollections(choice)).toEqual([]);
});
it('still asks for confirmation when only one Walsall round remains',async()=>{
  vi.useFakeTimers().setSystemTime(new Date('2027-01-15T12:00Z'));
  const rows=await walsallHolidays.lookupAddresses('WS4 1QZ');
  expect(rows).toHaveLength(1);
  expect(nextStep('E08000030',rows).kind).toBe('choose');
});
