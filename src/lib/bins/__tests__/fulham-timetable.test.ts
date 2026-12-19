import {buildCalendar} from '../accounts/ics';
import {it,expect} from 'vitest';
import {mapEvents} from '../uk-bin-day';
import {readCopy} from '../device-calendar';
import {obsoleteSchedule} from '../collection-time';
import {fulhamLater} from '../fulham-timetable';
import {fulhamCollections} from '../adapters/hammersmith-fulham';
import type {BinSchedule} from '../types';

const code='E09000013';
const now=new Date('2026-12-18T22:00Z');
const visits=(days:string[],date=now)=>mapEvents({uprn:'123456',council:code,
  dates:days.flatMap(day=>['Waste','Recycling'].map(label=>({date:day,type:{label}})))},'123456',date,code);
const home:BinSchedule={gss_code:code,council:'H&F',postcode:'SW6 3DT',address:'1 Example, SW6 3DT',
  uprn:'pm-123456',cached_at:now.toISOString(),expires_at:'2026-12-18T23:00:00.000Z',collections:visits(['2026-12-18'])};
const area={...home,uprn:home.postcode,address:home.postcode,
  collections:fulhamCollections('<div class="nearest-search-results"><ol><li>Friday - Waste</li><li>Friday - Recycling</li></ol></div>',now)};

it('moves both Christmas closures before filtering and deduplicates each service',()=>{
  const rows=visits(['2026-12-25','2026-12-26','2027-01-01'],new Date('2026-12-27T11:00Z'));
  expect(rows.map(c=>c.date)).toEqual(['2026-12-27','2026-12-27','2027-01-02','2027-01-02']);
  expect(rows.every(c=>c.dateSource==='holiday')).toBe(true);
  expect(visits(['2026-12-27','2027-01-02']).every(c=>c.dateSource==='council')).toBe(true);
});
it('rejects superseded saved dates',()=>{
  expect(readCopy(JSON.stringify(home),now)).toBeTruthy();
  const collections=home.collections.map(c=>({...c,date:'2026-12-26'}));
  expect(readCopy(JSON.stringify({...home,collections}),now)).toBeNull();
  expect(obsoleteSchedule(code,collections)).toBe(true);
  const output=buildCalendar({collections,code,council:'H&F',siteUrl:'https://example.org',uidSeed:'test',now});
  expect(output).toContain('DTSTART;VALUE=DATE:20261227');
  expect(output).not.toContain('DTSTART;VALUE=DATE:20261226');
});
it('shows subsequent postcode estimates separately after matching both bins',()=>{
  const later=fulhamLater(home,area,now);
  expect(later.map(c=>c.date)).toEqual(['2026-12-27','2027-01-02','2027-01-08','2027-01-15','2027-01-22'].flatMap(d=>[d,d]));
  expect(later.slice(0,4).every(c=>c.dateSource==='holiday')).toBe(true);
  expect(later.slice(4).every(c=>c.dateSource==='estimate')).toBe(true);
  expect(home.collections).toHaveLength(2);
});
it('does not combine another postcode, a stale reply or an incomplete or contradictory calendar',()=>{
  for(const other of [{postcode:'SW6 5ED'},{uprn:'pm-123456'},{stale:true},{collections:area.collections.slice(1)}]){
    expect(fulhamLater(home,{...area,...other},now)).toEqual([]);
  }
  expect(fulhamLater({...home,collections:home.collections.slice(1)},area,now)).toEqual([]);
  expect(fulhamLater({...home,collections:visits(['2026-12-24'])},area,now)).toEqual([]);
});

it('requires the same original weekday when both Friday and Saturday move to Sunday',()=>{
  const at=new Date('2026-12-19T12:00Z');
  const friday={...home,collections:visits(['2026-12-25'],at)};
  const saturday={...home,collections:visits(['2026-12-26'],at)};
  const later=fulhamLater(friday,area,at);
  expect(later[0].date).toBe('2027-01-02');
  expect(later[0].usualDate).toBe('2027-01-01');
  expect(fulhamLater(saturday,area,at)).toEqual([]);
  expect(fulhamLater({...home,collections:visits(['2026-12-26','2026-12-25'],at)},area,at)).toEqual([]);
  expect(fulhamLater({...home,collections:visits(['2026-12-27'],at)},area,at)).toEqual([]);
  const mixed=fulhamCollections('<div class="nearest-search-results"><ol><li>Friday and Saturday - Recycling</li><li>Friday - Waste</li></ol></div>',at);
  expect(fulhamLater(friday,{...area,collections:mixed},at)).toEqual([]);
  expect(obsoleteSchedule(code,friday.collections.map(c=>({...c,usualDate:undefined})))).toBe(true);
  expect(readCopy(JSON.stringify(friday),now)?.collections[0].usualDate).toBe('2026-12-25');
  expect(readCopy(JSON.stringify({...home,collections:friday.collections.map(c=>({...c,usualDate:'2026-12-21'}))}),now)).toBeNull();
});
it('requires a new Fulham check after the last matched home date',async()=>{
  const {coverageResult}=await import('../coverage-window');
  expect(coverageResult(code,'verified','2026-12-27')).toBe('verified');
  expect(coverageResult(code,'verified','2026-12-28')).toBe('pending');
});
