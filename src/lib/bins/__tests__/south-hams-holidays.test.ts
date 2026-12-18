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
