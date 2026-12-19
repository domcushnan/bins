import {expect,it} from 'vitest';
import {mapEvents} from '../uk-bin-day';
import {obsoleteSchedule} from '../collection-time';
import {readCopy} from '../device-calendar';
import {buildCalendar} from '../accounts/ics';
import labels from '../../../../public/postcode-buildings.json';

const code='E07000041';
const now=new Date('2026-12-18T12:00Z');
const event=(date:string,label:string)=>({date,type:{label}});
const reported=[event('2026-12-23','Garden waste'),event('2026-12-23','Refuse'),event('2027-01-02','Recycling')];
function result(uprn:string,dates=reported){
  return mapEvents({uprn,council:code,dates},uprn,now,code);
}

it('corrects exactly one checked caddy, only while the original pair of other services still matches',()=>{
  const homes:string[][]=JSON.parse(labels.buildings)[code]['EX4 6JQ'];
  expect(homes).toHaveLength(63);
  const matches=homes.filter(row=>result(row[2]).some(c=>c.bin_type==='food'));
  expect(matches).toHaveLength(1);
  const id=matches[0][2];
  expect(result(id).find(c=>c.bin_type==='food')).toMatchObject({date:'2026-12-23',dateSource:'calendar'});
  expect(result(id,reported.slice(0,2)).map(c=>c.bin_type)).toEqual(['general']);
  expect(result(id,[...reported,event('2026-12-24','Food waste')]).filter(c=>c.bin_type==='food').map(c=>c.date)).toEqual(['2026-12-24']);
  expect(result(id,reported.slice(1))).toHaveLength(2);
  expect(result(id,reported).some(c=>c.bin_type==='garden')).toBe(false);
});
it('preserves genuine garden dates after the break and drops old winter reminders',()=>{
  const [refuse,recycling]=result('123456');
  expect([refuse.bin_type,recycling.bin_type]).toEqual(['general','recycling']);
  const dates=['2026-12-23','2027-01-24','2027-01-25','2027-01-27'].map(d=>event(d,'Garden waste'));
  expect(result('123456',dates).map(c=>c.date)).toEqual(['2027-01-25','2027-01-27']);
  const collections=[{...refuse,bin_type:'garden' as const},recycling];
  expect(obsoleteSchedule(code,collections)).toBe(true);
  const copy={collections,council:'Exeter',postcode:'EX4 6JQ',address:'Selected property near EX4 6JQ',gss_code:code,
    uprn:'pm-123456',cached_at:now.toISOString(),expires_at:'2026-12-18T13:00:00.000Z'};
  expect(readCopy(JSON.stringify(copy),now)).toBeNull();
  expect(readCopy(JSON.stringify({...copy,collections:[refuse,recycling]}),now)).toBeTruthy();
  const ics=buildCalendar({...copy,code,now,siteUrl:'https://example.org',uidSeed:'test'});
  expect(ics).not.toContain('DTSTART;VALUE=DATE:20261223');
  expect(ics).toContain('DTSTART;VALUE=DATE:20270102');
});

it('keeps the 29 December correction local to the matching food, refuse and recycling check',()=>{
  const homes:string[][]=JSON.parse(labels.buildings)[code]['EX1 3AR'];
  const dates=[event('2027-01-05','Recycling'),event('2026-12-29','Garden waste'),event('2026-12-29','Refuse')];
  const corrected=homes.filter(([, ,id])=>result(id,dates).some(c=>c.bin_type==='food'));
  expect(corrected).toHaveLength(1);
  const id=corrected[0][2];
  expect(result(id,dates).find(c=>c.bin_type==='food')).toMatchObject({date:'2026-12-29',dateSource:'calendar'});
  expect(result(id,reported).some(c=>c.bin_type==='food')).toBe(false);
  for(const changed of [[event('2027-01-06','Recycling'),...dates.slice(1)],dates.slice(0,2),[...dates,event('2027-01-28','Garden waste')]]){
    expect(result(id,changed).some(c=>c.bin_type==='food')).toBe(false);
  }
  const updated=result(id,[...dates,event('2026-12-30','Food waste')]);
  expect(updated.filter(c=>c.bin_type==='food').map(c=>c.date)).toEqual(['2026-12-30']);
});
