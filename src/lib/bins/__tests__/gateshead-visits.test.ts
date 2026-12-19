import {expect,it} from 'vitest';
import {gatesheadVisits} from '../gateshead-holidays';
import {collectionLabel} from '../collection-label';
import {standardContainers} from '../containers';
import {mapEvents} from '../uk-bin-day';
import {readCopy} from '../device-calendar';
import {buildCalendar} from '../accounts/ics';
import type {BinCollection} from '../types';

const council='E08000037',uprn='12345678';
const rows:BinCollection[]=['2026-12-25','2026-12-28','2027-01-01','2027-01-08'].map((date,i)=>({
  date,colour:'unknown',frequency:'unknown',dateSource:'council',bin_type:i===2?'recycling':'general',
}));
const now=new Date('2026-12-26T08:30Z');
it('applies both holiday moves before filtering and omits the closed Monday',()=>{
  const dates=rows.map(r=>({date:r.date,type:{label:r.bin_type==='general'?'Household Waste':'Recycling'}}));
  const result=mapEvents({council,uprn,dates},uprn,now,council);
  expect(result.map(c=>[c.date,c.dateSource])).toEqual([
    ['2026-12-27','holiday'],['2027-01-02','holiday'],['2027-01-08','council']]);
  expect(collectionLabel(council,result[1])).toBe('Blue recycling bin · Holiday timetable');
  expect(standardContainers(council,result[1])[0].colour).toBe('blue');
  expect(mapEvents({council,uprn,dates},uprn,new Date('2027-01-03'),council)).toEqual(result.slice(2));
});
it('prefers an already moved visit regardless of input order',()=>{
  const moved={...rows[0],date:'2026-12-27'};
  for(const input of [[moved,...rows],[...rows,moved]]){
    const fixed=gatesheadVisits(input);
    expect(fixed).toHaveLength(3);
    expect(fixed[0]).toEqual(moved);
    expect(gatesheadVisits(fixed)).toEqual(fixed);
  }
});
it('updates a recent saved copy and exports the same corrected dates',()=>{
  const home={gss_code:council,council:'Gateshead',address:'1 Example Road, NE9 7BL',postcode:'NE9 7BL',
    uprn:'pm-'+uprn,cached_at:'2026-12-25T18:00:00Z',expires_at:'2026-12-25T19:00:00Z',collections:rows};
  expect(readCopy(JSON.stringify(home),now)?.collections).toEqual(gatesheadVisits(rows));
  const ics=buildCalendar({...home,code:council,now,uidSeed:'test',siteUrl:'https://example.org'});
  expect(ics.match(/DTSTART;VALUE=DATE:\d+/g)).toEqual(['20261227','20270102','20270108'].map(d=>'DTSTART;VALUE=DATE:'+d));
});
