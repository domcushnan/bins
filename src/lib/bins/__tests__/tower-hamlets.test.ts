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

it('excludes the contested holiday week and preserves combined organics for numbered homes',async()=>{
  const {mapEvents}=await import('../uk-bin-day');
  const {collectionLabel}=await import('../collection-label');
  const council='E09000030',uprn='12345678';
  const dates=['2026-12-24','2026-12-30','2027-01-07','2027-01-14'].flatMap(date=>
    ['Food/Garden Waste','General Waste','Recycling'].map(label=>({date,type:{label}})));
  const get=()=>mapEvents({council,uprn,dates},uprn,new Date('2026-12-18T12:00Z'),council);
  const rows=get();
  expect(rows).toHaveLength(9);
  expect(rows[0].date).toBe('2026-12-30');
  expect(rows.slice(0,3).map(c=>collectionLabel(council,c))).toEqual(['Food/garden waste','General waste','Recycling']);
  expect(obsoleteSchedule(council,rows)).toBe(false);
  dates.push({date:'2027-01-14',type:{label:'Unknown'}});
  expect(get()).toEqual([]);
});
