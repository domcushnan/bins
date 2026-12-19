import {expect,it} from 'vitest';
import {mapEvents} from '../uk-bin-day';
import {scheduleDates} from '../collection-time';
import {readCopy} from '../device-calendar';
import {buildCalendar} from '../accounts/ics';
import {paperWindow} from '../boston-holidays';

const code='E07000136';
const row=(date:string,label:string)=>({date,type:{label}});
const purple='Purple/Purple-Lidded Paper/Card Bin';
const dates=[row('2026-12-25','Green Refuse Bin'),row('2026-12-28',purple),
  row('2026-12-28','Outdoor Food Waste Caddy'),row('2027-01-14','Blue Recycling Bin')];
function visits(today:string,entries=dates){
  return mapEvents({council:code,uprn:'12345678',dates:entries},'12345678',new Date(today+'T12:00Z'),code);
}
it('moves only the displaced Boston refuse and presents paper as a range',()=>{
  const events=visits('2026-12-27');
  const data=scheduleDates(code,events);
  expect(data.collections.map(c=>[c.date,c.bin_type,c.dateSource])).toEqual([
    ['2026-12-28','general','holiday'],['2026-12-28','food','council'],['2027-01-14','recycling','council'],
  ]);
  expect(data.collectionWindows).toEqual([paperWindow]);
  expect(scheduleDates(code,visits('2027-01-02')).collectionWindows).toEqual([paperWindow]);
  expect(visits('2027-01-03')).toHaveLength(1);
  expect(visits('2026-12-20',[row('2026-12-31',purple)])[0].dateSource).toBe('council');
});
it('never exports a possible paper day, even for duplicate or conflicting dates',()=>{
  const events=visits('2026-12-21',[...dates,row('2026-12-28','Green Refuse Bin'),row('2027-01-02',purple)]);
  expect(events).toHaveLength(4);
  const ics=buildCalendar({code,council:'Boston',uidSeed:'sample',siteUrl:'https://example.org',collections:events});
  expect(ics).toContain('DTSTART;VALUE=DATE:20261228');
  expect(ics).not.toMatch(/DTSTART;VALUE=DATE:(20261229|20270102|20261225)/);
});
it('preserves Boston paper windows on device and rejects obsolete single dates',()=>{
  const now=new Date('2026-12-23T12:00Z');
  const home={gss_code:code,council:'Boston',postcode:'PE21 7NJ',address:'1 Fictional Lane, PE21 7NJ',
    uprn:'pm-12345678',cached_at:now.toISOString(),expires_at:'2026-12-23T13:00:00Z',
    ...scheduleDates(code,visits('2026-12-23'))};
  expect(readCopy(JSON.stringify(home),now)?.collectionWindows).toEqual([paperWindow]);
  expect(readCopy(JSON.stringify({...home,collections:[{...home.collections[0],date:'2026-12-25'}]}),now)).toBeNull();
});
