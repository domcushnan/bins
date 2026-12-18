import {expect,it} from 'vitest';
import {mapPoints} from '../powys-map';
import {rotherChecked} from '../rother-checked';
import {readCopy} from '../device-calendar';

const place={gss_code:'E07000064',postcode:'TN33 0BD',council_name:'Rother',latitude:50.916017,longitude:0.49578};
const now=new Date('2026-12-18T23:00:00Z');

it('uses the checked Rother dates for one offered home only, including the separate food day',async()=>{
  const offers=await mapPoints(place);
  const matches=offers.filter(o=>rotherChecked(o,now));
  expect(matches).toHaveLength(1);
  const hit=matches[0];
  const schedule=rotherChecked(hit,now)!;
  expect(schedule.collections.map(v=>[v.date,v.bin_type])).toEqual([
    ['2026-12-23','general'],['2026-12-24','food'],['2027-01-02','recycling'],
  ]);
  expect(rotherChecked({...hit,postcode:'TN40 1SX'},now)).toBeNull();
  expect(rotherChecked(hit,new Date('2026-12-17'))).toBeNull();
  expect(rotherChecked(hit,new Date('2026-12-24'))?.collections.map(v=>v.bin_type)).toEqual(['food','recycling']);
  expect(rotherChecked(hit,new Date('2027-01-03'))).toBeNull();
  const copy={...hit,...schedule,gss_code:place.gss_code,council:'Rother',address:hit.display};
  expect(readCopy(JSON.stringify(copy),now)?.rotherCopy).toBe(true);
  expect(readCopy(JSON.stringify({...copy,gss_code:'W06000023'}),now)).toBeNull();
});

it.each([
  ['TN40 2GR',50.854308,0.488192,50,'2026-12-22'],
  ['TN40 2RA',50.853415,0.496315,3,'2026-12-22'],
  ['TN40 1SX',50.842826,0.49139,74,'2026-12-22'],
] as const)('checks only the exact open choice in %s',async(postcode,latitude,longitude,count,food)=>{
  const offers=await mapPoints({...place,postcode,latitude,longitude});
  expect(offers.filter(o=>o.display.endsWith(', '+postcode))).toHaveLength(count);
  const matches=offers.flatMap(o=>rotherChecked(o,now)?.collections??[]);
  expect(matches).toHaveLength(3);
  expect(matches.find(c=>c.bin_type==='food')?.date).toBe(food);
});
