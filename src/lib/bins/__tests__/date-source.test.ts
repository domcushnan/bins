import {expect,it} from 'vitest';
import {dateNotice} from '../date-source';

it('distinguishes projected dates, mixed schedules and limited coverage',()=>{
  expect(dateNotice('E09000017')).toContain('estimated');
  expect(dateNotice('N09000003')).toContain('one next date');
  expect(dateNotice('E07000085')).toContain('separate calendars');
  expect(dateNotice('W06000021')).toBeNull();
});
