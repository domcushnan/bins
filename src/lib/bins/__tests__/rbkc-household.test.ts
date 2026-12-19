import {expect,it} from 'vitest';
import {rbkcHousehold,rbkcWeekdays} from '../rbkc-household';

it('shows closures separately with no substitute on Boxing Day or either Monday',()=>{
  const rows=rbkcHousehold(['Tuesday','Friday'],'2026-12-19');
  expect(rows.filter(r=>!r.closed).map(r=>r.date)).toEqual(['2026-12-22','2026-12-29','2027-01-05','2027-01-08']);
  expect(rows.filter(r=>r.closed).map(r=>r.date)).toEqual(['2026-12-25','2027-01-01']);
  expect(rbkcHousehold(['Monday','Saturday'],'2026-12-26').slice(0,2)).toEqual([
    {date:'2026-12-26',closed:undefined},{date:'2026-12-28',closed:undefined}]);
});
it('requires two distinct known days and a valid date in the published window',()=>{
  for(const days of [[],['Monday'],['Tuesday','Tuesday'],['Friday','North'],['Monday','Friday','Sunday']])
    expect(rbkcHousehold(days,'2026-12-22')).toEqual([]);
  for(const today of ['2026-12-18','2027-02-29','2027-04-01',''])
    expect(rbkcHousehold(['Wednesday','Friday'],today)).toEqual([]);
});
it('includes today, skips Good Friday and stops at the March cut-off across the clock change',()=>{
  expect(rbkcHousehold(['Friday','Wednesday'],'2027-03-26')).toEqual([
    {date:'2027-03-26',closed:'Good Friday'},{date:'2027-03-31',closed:undefined}]);
  for(const [idx,day] of rbkcWeekdays.entries())for(const other of rbkcWeekdays.slice(idx+1)){
    const rows=rbkcHousehold([day,other],'2027-01-10');
    expect(rows).toHaveLength(6);
    expect(new Set(rows.map(r=>r.date)).size).toBe(6);
    expect(rbkcHousehold([other,day],'2027-01-10')).toEqual(rows);
  }
});
