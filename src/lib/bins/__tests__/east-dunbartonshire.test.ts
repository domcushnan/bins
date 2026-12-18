import {expect,it} from 'vitest';
import {eastDunbartonDates} from '../adapters/east-dunbartonshire';
import {collectionLabel} from '../collection-label';
import {obsoleteSchedule} from '../collection-time';

const row=(css:string,date:string)=>`<tr><td class="${css}"></td><td><strong>Today</strong><span>${date}</span></td></tr>`;
const parse=(rows:string)=>eastDunbartonDates('<table class="bin-table">'+rows+'</table>');
it('keeps both East Dunbartonshire recycling containers and replaces old garden labels',()=>{
  const brown=row('plastic-bin','Thursday, 31 December 2026');
  const dates=parse(brown+brown+row('recycling-bin','Thursday, 31 December 2026')+
    row('food-caddy','Friday, 18 December 2026')+row('rubbish-bin','Saturday, 19 December 2026'));
  expect(dates.map(c=>[c.date,c.bin_type,c.colour])).toEqual([
    ['2026-12-31','recycling','brown'],['2026-12-31','recycling','blue'],
    ['2026-12-18','food','grey'],['2026-12-19','general','grey']]);
  expect(collectionLabel('S12000045',dates[0])).toContain('Plastic');
  expect(collectionLabel('S12000045',dates[1])).toContain('Paper');
  expect(obsoleteSchedule('S12000045',dates)).toBe(false);
  expect(obsoleteSchedule('S12000045',[{...dates[0],bin_type:'garden',dateSource:undefined}])).toBe(true);
});
it('never borrows a date from another row',()=>{
  expect(parse(row('food-caddy','Unavailable')+row('unknown','Friday, 18 December 2026')+
    row('rubbish-bin','31 February 2027'))).toEqual([]);
});
