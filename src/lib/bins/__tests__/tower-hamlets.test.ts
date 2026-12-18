import {expect,it} from 'vitest';
import {towerChoices,towerDates} from '../adapters/tower-hamlets';
import {obsoleteSchedule} from '../collection-time';
import {buildCalendar} from '../accounts/ics';

const segment={OBJECTID:1,Street_Name:'Example Street',Property_Numbers:'1 - 5',Time_Band_AM:'09.25-11.25',Time_Band_PM:'19.55-21.55'};
const pc='ZZ1 1ZZ';
it('keeps distinct property ranges and supplies no fictional postcode fallback',()=>{
  const choices=towerChoices([segment,{...segment,OBJECTID:2,Property_Numbers:'10 - 12'},segment],pc);
  expect(choices.length).toBe(2);
  expect(choices[1].display).toContain('10 - 12');
  expect(choices[0].display).toContain('09:25–11:25 and 19:55–21:55');
  expect(towerChoices([],pc)).toEqual([]);
  expect(towerChoices([{...segment,Time_Band_PM:'invalid'}],pc)).toEqual([]);
});
it('shows both sack types on Sunday and excludes unsupported holiday dates and old cache rows',()=>{
  const now=new Date('2026-12-20T06:00Z');
  const rows=towerDates(towerChoices([segment],pc)[0],now);
  expect(rows.filter(c=>c.date==='2026-12-20').map(c=>c.bin_type)).toEqual(['general','recycling']);
  expect(rows.some(c=>c.date==='2026-12-25')).toBe(false);
  expect(rows.every(c=>c.dateSource==='estimate')).toBe(true);
  expect(obsoleteSchedule('E09000030',[{...rows[0],dateSource:undefined}])).toBe(true);
  const feed=buildCalendar({code:'E09000030',council:'Council',collections:rows,uidSeed:'test',siteUrl:'https://example.invalid',now});
  expect(feed.replace(/\r\n /g,'')).toContain('09:25–11:25 and 19:55–21:55');
  expect(feed).not.toContain('Example Street');
});
