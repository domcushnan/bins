import {expect,it} from 'vitest';
import {peterboroughCalendar} from '../adapters/peterborough';
import {obsoleteSchedule} from '../collection-time';

it('keeps the green and black Peterborough bins separate even on a shared day',()=>{
  const day = new Date(Date.now()+86400000).toISOString().slice(0,10).replaceAll('-','');
  const event = (colour:string)=>['BEGIN:VEVENT','DTSTART;VALUE=DATE:'+day,'SUMMARY:Empty Bin 240L '+colour,'END:VEVENT'].join('\r\n');
  const dates = peterboroughCalendar(event('Green')+'\r\n'+event('Black'));
  expect(dates.find(d=>d.bin_type==='recycling')?.colour).toBe('green');
  expect(dates.map(d=>d.bin_type).sort()).toEqual(['general','recycling']);
  expect(obsoleteSchedule('E06000031',dates)).toBe(false);
  expect(obsoleteSchedule('E06000031',[{...dates[0],bin_type:'other'}])).toBe(true);
});
