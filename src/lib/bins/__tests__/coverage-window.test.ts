import {expect,it} from 'vitest';
import {withinCoverageWindow} from '../coverage-window';

it.each([
  ['E06000051','2027-03-17','2027-03-18'],
  ['E06000008','2027-05-31','2027-06-01'],
  ['E07000202','2027-01-14','2027-01-15'],
])('expires the %s check after the last published day',(code,last,after)=>{
  expect(withinCoverageWindow(code,last)).toBe(true);
  expect(withinCoverageWindow(code,after)).toBe(false);
  expect(withinCoverageWindow('W06000023',after)).toBe(true);
});
