import {expect,it} from 'vitest';
import {aberdeenshireDates} from '../adapters/aberdeenshire';
import {standardContainers} from '../containers';
import {collectionLabel} from '../collection-label';
import {obsoleteSchedule} from '../collection-time';

const code='S12000034';
const row=(date:string,service:string)=>`<tr><td>${date}</td><td>Thursday</td><td>${service}</td><td>3 weekly</td></tr>`;
it('keeps the three weekly bins and the weekly caddy on the exact Aberdeenshire dates',()=>{
  const events=aberdeenshireDates(row('24/12/2026','Refuse and food waste')+
    row('31/12/2026','Blue lid bin recycling and food waste')+
    row('07/01/2027','Orange lid bin recycling and food waste'));
  expect(events.map(c=>[c.date,c.bin_type,standardContainers(code,c)[0].lid])).toEqual([
    ['2026-12-24','general','black'],['2026-12-24','food',undefined],
    ['2026-12-31','recycling','blue'],['2026-12-31','food',undefined],
    ['2027-01-07','recycling','orange'],['2027-01-07','food',undefined]]);
  for(const c of events){
    expect(c.frequency).toBe(c.bin_type==='food'?'weekly':'three-weekly');
    expect(standardContainers(code,c)[0].colour).toBeNull();
    expect(collectionLabel(code,c)).toBe(c.notes);
  }
  expect(obsoleteSchedule(code,events)).toBe(false);
  expect(obsoleteSchedule(code,[{...events[1],dateSource:undefined}])).toBe(true);
});
it('does not add missing services or invent a recycling lid',()=>{
  const events=aberdeenshireDates(row('31/02/2027','Refuse')+row('07/01/2027','Recycling'));
  expect(events).toHaveLength(1);
  expect(standardContainers(code,events[0])).toEqual([]);
});
