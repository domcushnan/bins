import {expect,it} from 'vitest';
import {createHash} from 'node:crypto';
import {mapPoints,pointDirectory} from '../powys-map';
const place={postcode:'SY22 6FG',gss_code:'W06000023',council_name:'Powys',latitude:52.728601,longitude:-3.104761};
it('retains the nearby picker and identifies only exact ONSUD matches',async()=>{
  const offers=await mapPoints(place);
  const matching=offers.filter(c=>c.point?.postcodeMatch);
  expect(offers.length).toBe(250);
  expect(new Set(matching.map(c=>c.uprn)).size).toBe(11);
  const unknown=await mapPoints({...place,postcode:'ZZ1 1ZZ'});
  expect(unknown.map(o=>o.uprn)).toEqual(offers.map(o=>o.uprn));
  expect(unknown.some(c=>c.point?.postcodeMatch)).toBe(false);
});
it('disables the index if a layer changes order or is truncated',()=>{
  const raw='1,2,3;4,5,6';
  const data={sha256:createHash('sha256').update(raw).digest('hex'),codes:'SY22 6FG',index:'AQAAAA=='};
  expect(pointDirectory(raw,2,data)?.ids.readUInt16LE(0)).toBe(1);
  expect(pointDirectory('4,5,6;1,2,3',2,data)).toBeNull();
  expect(pointDirectory(raw,3,data)).toBeNull();
});
