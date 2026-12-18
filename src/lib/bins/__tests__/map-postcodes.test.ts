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

const samples=[
  ['LD3 7HD', 'W06000023', 31, 51.943782, -3.38475],
  ['LL16 5AQ', 'W06000004', 45, 53.20342, -3.45884],
  ['CF48 1EW', 'W06000024', 57, 51.762273, -3.398752],
  ['CF34 0YA', 'W06000013', 34, 51.639246, -3.658387],
  ['LN4 2BE', 'E07000139', 22, 53.168375, -0.413297],
  ['PE12 6PT', 'E07000140', 7, 52.801081, -0.064321],
  ['TN40 2GR', 'E07000064', 50, 50.854308, 0.488192],
  ['TN22 5JW', 'E07000065', 57, 50.964719, 0.106082],
  ['G78 1JB', 'S12000011', 45, 55.811164, -4.402241],
  ['KA19 7NQ', 'S12000028', 18, 55.3123, -4.549916],
  ['DG4 6SR', 'S12000006', 51, 55.380913, -4.001465],
  ['EH42 1GG', 'S12000010', 65, 55.990332, -2.513999],
  ['KY5 9QB', 'S12000047', 83, 56.131509, -3.318247],
 ] as const;
it.each(samples)('only offers supplementary labels at exact postcode points in %s',async(postcode,gss_code,count,latitude,longitude)=>{
  const offers=await mapPoints({postcode,gss_code,council_name:'Test',latitude,longitude});
  const named=offers.filter(a=>a.display.endsWith(', '+postcode));
  expect(named.length).toEqual(count);
  expect(named.every(a=>a.point?.postcodeMatch)).toBe(true);
  expect(new Set(named.map(a=>a.display)).size).toBe(count);
  expect(new Set(offers.map(a=>a.uprn)).size).toBe(offers.length);
});
