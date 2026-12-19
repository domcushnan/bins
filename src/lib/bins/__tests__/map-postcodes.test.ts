import {expect,it} from 'vitest';
import {createHash} from 'node:crypto';
import {mapPoints,pointDirectory} from '../powys-map';
const place={postcode:'SY22 6FG',gss_code:'W06000023',council_name:'Powys',latitude:52.728601,longitude:-3.104761};
it('retains the nearby picker and identifies only exact ONSUD matches',async()=>{
  const offers=await mapPoints(place);
  const matching=offers.filter(c=>c.point?.postcodeMatch);
  expect(offers.length).toBe(250);
  expect(new Set(matching.map(c=>c.uprn)).size).toBe(11);
  expect(matching.some(c=>c.postcodeConflict)).toBe(false);
  expect(offers.some(c=>c.postcodeConflict && !c.display.endsWith(', '+place.postcode))).toBe(true);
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
  ['NG19 8SZ', 'E07000033', 44, 53.180975, -1.253357],
  ['EX8 3DT', 'E07000040', 35, 50.626632, -3.408943],
  ['EX4 6JQ', 'E07000041', 63, 50.733009, -3.522395],
  ['EX20 3PY', 'E07000047', 15, 50.772238, -4.125613],
  ['BS24 9XL', 'E06000024', 75, 51.325502, -2.947619],
  ['WF17 0AP', 'E08000034', 15, 53.726668, -1.635993],
  ['NE31 2EW', 'E08000023', 18, 54.960573, -1.523587],
  ['LE67 6LQ', 'E07000134', 26, 52.69138, -1.384587],
  ['HU3 2ND', 'E06000010', 7, 53.741389, -0.356576],
  ['BH21 4BH', 'E06000059', 37, 50.798294, -2.076636],
  ['BS35 2FW', 'E06000025', 66, 51.602908, -2.503445],
  ['B42 2EW', 'E08000025', 47, 52.537917, -1.919098],
  ['B43 7AY', 'E08000028', 33, 52.559116, -1.935668],
  ['RG17 0JR', 'E06000037', 53, 51.413108, -1.523018],
  ['CV47 2TQ', 'E07000221', 48, 52.214389, -1.431417],
  ['WA1 3QR', 'E06000007', 64, 53.395608, -2.580017],
  ['SW6 6AD', 'E09000013', 27, 51.479317, -0.213127],

  ['SY18 6DJ', 'W06000023', 6, 52.444985, -3.53611],
  ['BH16 5PZ', 'E06000059', 8, 50.742202, -2.03418],
  ['EX1 3AR', 'E07000041', 25, 50.723444, -3.494118],
  ['LD3 7HD', 'W06000023', 31, 51.943782, -3.38475],
  ['DE55 3NN', 'E07000033', 3, 53.097723, -1.341045],
  ['SY21 7RA', 'W06000023', 4, 52.665438, -3.139735],
  ['SY21 7UL', 'W06000023', 6, 52.669862, -3.139614],
  ['LL16 5AQ', 'W06000004', 45, 53.20342, -3.45884],
  ['CF48 1EW', 'W06000024', 57, 51.762273, -3.398752],
  ['CF34 9BD', 'W06000013', 3, 51.604795, -3.653449],
  ['CF36 3NR', 'W06000013', 19, 51.489899, -3.704387],
  ['CF36 3PD', 'W06000013', 3, 51.491086, -3.706851],
  ['CF36 3RY', 'W06000013', 6, 51.494603, -3.711103],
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

it.each([
  ['LD6 5HF','W06000023',52.253565,-3.63854,83,46],
  ['NP8 1NU','W06000023',51.85378,-3.278037,83,23],
  ['G76 0PW','S12000011',55.703819,-4.269222,16,1],
  ['CF32 8AH','W06000013',51.626633,-3.585383,50,1],
] as const)('keeps remote exact postcode points separate from nearby suggestions at %s',async(postcode,gss_code,latitude,longitude,total,remote)=>{
  const input={postcode,gss_code,latitude,longitude,council_name:'Test'};
  const offers=await mapPoints(input);
  const nearby=await mapPoints({...input,postcode:'ZZ1 1ZZ'});
  expect(offers.slice(0,nearby.length).map(c=>c.uprn)).toEqual(nearby.map(c=>c.uprn));
  expect(offers.filter(c=>c.point?.postcodeMatch)).toHaveLength(total);
  expect(new Set(offers.map(c=>c.uprn)).size).toBe(offers.length);
  const added=offers.filter(c=>c.point?.distant);
  expect(added).toHaveLength(remote);
  expect(added.every(c=>c.point?.postcodeMatch && !c.display.includes(','))).toBe(true);
  expect(nearby.every(c=>!c.point?.distant && !c.point?.postcodeMatch)).toBe(true);
});

it.each([
  ['SY10 0LF','W06000023',52.823657,-3.29696,16],
  ['SY21 7QT','W06000023',52.665124,-3.141561,12],
  ['SY21 7QL','W06000023',52.665402,-3.143505,8],
  ['CF33 6EB','W06000013',51.52739,-3.673694,40],
] as const)('shows corroborated labels on exact directory matches in %s',async(postcode,gss_code,latitude,longitude,count)=>{
  const rows=await mapPoints({...place,postcode,gss_code,latitude,longitude});
  const named=rows.filter(r=>r.display.endsWith(', '+postcode));
  expect(named).toHaveLength(count);
  expect(new Set(named.map(r=>r.uprn)).size).toBe(count);
  expect(named.every(r=>r.point?.postcodeMatch && !r.postcodeConflict)).toBe(true);
});

it('marks conflicting Bridgend labels for review and preserves property identity',async()=>{
  const area={...place,gss_code:'W06000013'};
  const old=await mapPoints({...area,postcode:'CF33 6DY',latitude:51.528055,longitude:-3.674959});
  const revised=await mapPoints({...area,postcode:'CF33 6EB',latitude:51.52739,longitude:-3.673694});
  const flagged=old.filter(r=>r.postcodeConflict && r.display.endsWith(', '+r.postcode));
  expect(flagged).toHaveLength(40);
  expect(flagged.every(r=>!r.point?.postcodeMatch && revised.some(v=>v.uprn===r.uprn && v.point?.postcodeMatch))).toBe(true);
});

it.each([
  ['W06000013','CF32 0AE',51.531695,-3.644584],
  ['W06000013','CF32 0AF',51.531805,-3.639946],
  ['W06000013','CF32 0AH',51.531443,-3.647848],
  ['W06000023','LD3 9BU',51.948899,-3.392328],
  ['W06000023','SY22 5DN',52.766670,-3.271164],
] as const)('adds only the two postcode-matched Welsh houses in %s at %s',async(gss_code,postcode,latitude,longitude)=>{
  const options=await mapPoints({postcode,gss_code,latitude,longitude,council_name:'Test'});
  const named=options.filter(o=>o.display.endsWith(', '+postcode));
  expect(named).toHaveLength(2);
  expect(new Set(named.map(o=>o.uprn)).size).toBe(2);
  expect(new Set(named.map(o=>o.display)).size).toBe(2);
  expect(named.every(o=>o.point?.postcodeMatch && !o.postcodeConflict && !o.point.distant)).toBe(true);
  const other=await mapPoints({postcode:'ZZ1 1ZZ',gss_code,latitude,longitude,council_name:'Test'});
  expect(other.every(o=>o.display==='Selected property near ZZ1 1ZZ')).toBe(true);
});
