import {expect,it} from 'vitest';
import {mapPoints} from '../powys-map';
import copies from '../rother-checked.json';
import {checkedThrough} from '../coverage-window';
import {rotherChecked,rotherExpiry} from '../rother-checked';
import {readCopy} from '../device-calendar';

const place={gss_code:'E07000064',postcode:'TN33 0BD',council_name:'Rother',latitude:50.916017,longitude:0.49578};
const now=new Date('2026-12-19T18:00:00Z');

it('uses the checked Rother dates for one offered home only, including the separate food day',async()=>{
  const offers=await mapPoints(place);
  const matches=offers.filter(o=>rotherChecked(o,now));
  expect(matches).toHaveLength(1);
  const hit=matches[0];
  expect(rotherChecked({...hit,display:'Changed label'},now)).toBeNull();
  expect(rotherChecked({...hit,postcodeConflict:true},now)).toBeNull();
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
  ['TN31 7BH',50.953521,0.723190,38,'2026-12-21'],
  ['TN36 4LP',50.918411,0.726119,27,'2026-12-21'],
  ['TN5 7FE',51.053803,0.444960,25,'2026-12-24'],
  ['TN31 6ST',50.973070,0.690442,36,'2026-12-21'],
  ['TN35 4BN',50.875948,0.661826,7,'2026-12-21'],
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

it('keeps the public coverage cutoff tied to the last complete Rother example',()=>{
  const cutoffs=Object.values(copies).map(({events})=>{
    expect(events.map(([,type])=>type).sort()).toEqual(['food','general','recycling']);
    const days=events.map(([day])=>day);
    expect(days).toEqual([...days].sort());
    return days[0];
  });
  expect(checkedThrough.E07000064).toBe(cutoffs.sort().at(-1));
});

it('expires a date at London midnight including both clock changes',()=>{
  expect(rotherExpiry('2027-03-28')).toBe('2027-03-28T23:00:00.000Z');
  expect(rotherExpiry('2027-10-31')).toBe('2027-11-01T00:00:00.000Z');
});

it('retains both Thursday services until midnight, then only the January visit',async()=>{
  const offers=await mapPoints({...place,postcode:'TN5 7FE',latitude:51.053803,longitude:0.444960});
  const upcoming=(day:string)=>offers.flatMap(o=>rotherChecked(o,new Date(day))?.collections??[])
    .map(c=>[c.date,c.bin_type]);
  expect(upcoming('2026-12-24T23:59Z')).toEqual([
    ['2026-12-24','food'],['2026-12-24','recycling'],['2027-01-04','general'],
  ]);
  expect(upcoming('2026-12-25T00:00Z')).toEqual([['2027-01-04','general']]);
  expect(upcoming('2027-01-05T00:00Z')).toEqual([]);
});
