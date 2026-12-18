import {it,expect} from 'vitest';
import {matchHillingdonDates,hillingdonSchedule} from '../hillingdon-calendar';
import {mapEvents} from '../uk-bin-day';
import type {BinCollection} from '../types';

const now=new Date('2026-12-18T14:00:00Z');
const council='E09000017',uprn='123456789';
const dates=['Dry mixed recycling','Food waste','Garden Waste','Household waste'].map(label=>({date:'2026-12-22',type:{label}}));
const provider=mapEvents({uprn,council,dates},uprn,now,council);
const rows:BinCollection[]=(['recycling','food','garden','general'] as const).map(bin_type=>({
  bin_type,colour:'unknown',frequency:'unknown',date:'2026-12-22',dateSource:bin_type==='garden'?'council':'estimate',
}));
rows.unshift({...rows[0],date:'2026-12-30',dateSource:'holiday'},{...rows[1],date:'2027-01-12'});
it('marks only the four matching next dates and leaves the base schedule unchanged',()=>{
  const checked=matchHillingdonDates(rows,provider,now);
  expect(checked?.map(x=>x.dateSource)).toEqual(['holiday','estimate','calendar','calendar','calendar','calendar']);
  expect(rows[2].dateSource).toBe('estimate');
});
it('rejects partial, duplicate, shifted or conflicting calendars',()=>{
  for(const v of [provider.slice(1),[provider[1],...provider.slice(1)],
    [{...provider[0],date:'2026-12-30'},...provider.slice(1)],
    [{...provider[0],dateSource:'holiday' as const},...provider.slice(1)]])
    expect(matchHillingdonDates(rows,v,now)).toBeNull();
});
it('keeps future holiday dates and weekly estimates separate from next visits',()=>{
  const schedule=hillingdonSchedule(rows,provider,now);
  expect(schedule?.collections.map(row=>row.dateSource)).toEqual(Array(4).fill('calendar'));
  expect(schedule?.laterTimetable.map(row=>row.dateSource)).toEqual(['holiday','estimate']);
  expect(hillingdonSchedule(rows.slice(1),provider.slice(1),now)).toBeNull();
  expect(hillingdonSchedule([...rows,rows[2]],provider,now)).toBeNull();
});
