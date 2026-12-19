import {expect,it} from 'vitest';
import {withinCoverageWindow,coverageResult} from '../coverage-window';

it('retires the Edinburgh match after the last checked glass date',()=>{
  expect(coverageResult('S12000036','verified','2026-12-23')).toBe('verified');
  expect(coverageResult('S12000036','verified','2026-12-24')).toBe('pending');
});

it.each([
  ['E07000145','2027-01-02','2027-01-03'],
  ['E07000044','2027-01-16','2027-01-17'],
  ['E09000010','2027-01-09','2027-01-10'],
  ['E08000030','2027-01-15','2027-01-16'],
  ['E07000080','2027-01-02','2027-01-03'],
  ['E07000181','2027-03-31','2027-04-01'],
  ['E07000045','2027-03-31','2027-04-01'],
  ['W06000011','2027-02-10','2027-02-11'],
  ['E07000079','2027-01-14','2027-01-15'],
  ['E06000046','2027-03-25','2027-03-26'],
  ['E09000020','2027-03-31','2027-04-01'],
  ['E07000119','2027-03-25','2027-03-26'],
  ['E07000038','2027-01-15','2027-01-16'],
  ['E06000060','2027-01-16','2027-01-17'],
  ['N09000008','2027-01-15','2027-01-16'],
  ['E06000051','2027-03-17','2027-03-18'],
  ['E06000008','2027-05-31','2027-06-01'],
  ['E07000202','2027-01-14','2027-01-15'],
])('expires the %s check after the last published day',(code,last,after)=>{
  expect(withinCoverageWindow(code,last)).toBe(true);
  expect(withinCoverageWindow(code,after)).toBe(false);
  expect(withinCoverageWindow('W06000023',after)).toBe(true);
});

it('distinguishes the last Newry household date from the last printed date',()=>{
  const result=(d:string)=>coverageResult('N09000010','verified',d);
  expect(result('2027-04-22')).toBe('verified');
  expect(result('2027-04-23')).toBe('calendar');
  expect(result('2027-04-24')).toBe('unresolved');
});

it('keeps the St Mary’s weekly estimates after the festive dates expire',()=>{
  expect(coverageResult('E06000053','verified','2027-01-04')).toBe('verified');
  expect(coverageResult('E06000053','verified','2027-01-05')).toBe('estimates');
});

it('reports partial Rother coverage once no checked home retains all three next visits',()=>{
  expect(coverageResult('E07000064','verified','2026-12-23')).toBe('verified');
  expect(coverageResult('E07000064','verified','2026-12-24')).toBe('verified');
  expect(coverageResult('E07000064','verified','2026-12-25')).toBe('partial');
});

it('keeps South Hams calendars after the checked recycling dates pass',()=>{
  const result=(d:string)=>coverageResult('E07000044','verified',d);
  expect(result('2026-12-22')).toBe('verified');
  expect(result('2026-12-23')).toBe('verified');
  expect(result('2026-12-24')).toBe('verified');
  expect(result('2026-12-25')).toBe('partial');
  expect(result('2026-12-31')).toBe('partial');
  expect(result('2027-01-01')).toBe('calendar');
  expect(result('2027-01-16')).toBe('calendar');
  expect(result('2027-01-17')).toBe('unresolved');
});

it('retires full sample coverage after the last Larne recycling date',()=>{
  const result=(day:string)=>coverageResult('N09000008','verified','2027-01-'+day);
  expect(result('06')).toBe('verified');
  expect(result('07')).toBe('partial');
  expect(result('15')).toBe('partial');
  expect(result('16')).toBe('unresolved');
});

it('downgrades Teignbridge after its checked household rounds end',()=>{
  const result=(date:string)=>coverageResult('E07000045','verified',date);
  expect(result('2027-03-23')).toBe('verified');
  expect(result('2027-03-24')).toBe('partial');
  expect(result('2027-03-25')).toBe('calendar');
  expect(result('2027-04-01')).toBe('unresolved');
});

it('shows partial coverage once the checked Swansea black bags have gone',()=>{
  const result=(date:string)=>coverageResult('W06000011','verified',date);
  expect(result('2026-12-23')).toBe('verified');
  expect(result('2027-02-03')).toBe('verified');
  expect(result('2027-02-04')).toBe('partial');
  expect(result('2027-02-11')).toBe('unresolved');
});

it('keeps the live Mid Sussex property service when the separate festive timetable ends',()=>{
  expect(coverageResult('E07000228','verified','2027-01-10')).toBe('verified');
});

it('returns Forest of Dean to calendar only after the final matched address expires',()=>{
  const at=(d:string)=>coverageResult('E07000080','verified',d);
  expect(at('2026-12-28')).toBe('verified');
  expect(at('2026-12-29')).toBe('calendar');
  expect(at('2027-01-03')).toBe('unresolved');
});

it('downgrades Cotswold when only a refuse and recycling match remains',()=>{
  const at=(day:string)=>coverageResult('E07000079','verified',day);
  expect(at('2026-12-30')).toBe('verified');
  expect(at('2026-12-31')).toBe('partial');
  expect(at('2027-01-15')).toBe('unresolved');
});

it('retires Nuneaton street checks as the final collection weeks pass',()=>{
  const result=(day:string)=>coverageResult('E07000219','verified',day);
  expect(result('2027-09-22')).toBe('verified');
  expect(result('2027-09-23')).toBe('partial');
  expect(result('2027-09-29')).toBe('partial');
  expect(result('2027-09-30')).toBe('calendar');
  expect(result('2027-10-01')).toBe('pending');
});

it.each([
  ['N09000005','2027-02-12','2027-02-13'],
  ['E09000001','2027-12-31','2028-01-01'],
])('retires %s estimates at the end of the timetable',(code,last,after)=>{
  expect(coverageResult(code,'estimates',last)).toBe('estimates');
  expect(coverageResult(code,'estimates',after)).toBe('unresolved');
});
